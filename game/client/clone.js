// The clone: the sword it carries, where it is, and its posture.
//
// The sword: while the server's `holds` says its right hand holds a weapon,
// its right arm takes the carried pose (Attack's, the player's idle guard,
// in the grip its `holds` say: a weapon in two hands has the left on it
// too, `finish`) and that weapon is drawn in that hand; once the server releases it (the
// hand lost, or its grip), the arm is left to motion and the weapon falls
// as an item (Pieces.placeItems).
//
// Its place (`create`, `step`): it turns to face the player, at up to
// 180°/s standing, 60°/s kneeling, sitting or dragging, not at all
// crumpled; when the player comes within `range` it moves straight away
// from them at its posture's speed (SPEEDS), easing in and out, and stops
// once they are `range` + HYSTERESIS away, so it does not start and stop at
// the boundary. It stays `limit` from the arena's centre lines (0.6 m from
// the walls), sliding along a wall. It never meets pieces, and moving away
// it never pushes the player. Knob `evade` off: it neither moves nor turns.
//
// Its test dash (T, stage 3C, R4: `step`'s `order`): the player's dash, by
// Move's figures, straight away from the player (or straight back, with no
// player): Move.C.BOOST_SPEED × the order's `boostScale` (a tired body's,
// Wind.moveInput's) for BOOST_MS, held off the walls as its walk is; then it
// slides on at no more than BOOST_EXIT (or what it had going in), slowed
// by Move's friction (Move.friction), as the player does after a tap, while
// its walk goes on as before. Only standing, on its feet and not already
// dashing; `order.down` (crouched, opened: Move's `down`) refuses one and
// ends one running, as does a posture that is not standing. `s.dash` is
// { elapsed (ms), dir, speed, prior } while it runs (the pose's boost, the
// drop through Crouch.dashDrop, the smears read it); `s.dashes` counts them
// (Wind.paid pays for each).
// Yaw is Move's: yaw 0 faces −z, forward is [−sin yaw, 0, −cos yaw].
//
// Its posture (`posture`): 0 standing, 1 kneeling, 2 sitting, 3 dragging, 4
// crumpled, from its capabilities and what is left of its legs (`legs`).
// (the readout and bodies, slice 2: what `step` is given and the stance
// line sends is Down's state, 0..8: 4 limp, 5 down, 6 rolling, 7 crawling,
// 8 rising.)
//
// What is kept (`report`, `sent`, `restore`): the browser tells the server
// `stance 2 <x y z mm> <yaw pitch roll mrad> <posture>` (the tilt of the
// posture it has settled in) once the clone has
// been still for STILL_S or its posture changed, never when the line would
// say what was last sent, and at most one every MIN_GAP_MS (the server
// takes at most 5 a second); the server's `stance` frame on connect puts it
// back (or home, when it has none).
window.Clone = (() => {
  const CLONE = 2, RIGHT = 1;
  // its start: the place's `clone` anchor (the old room's [0, 0, 4], facing
  // the player's spawn at z = −4: yaw 0; the arena's, slice 1: the +z edge
  // of the field, on the ground there)
  const home = () => { const P = window.Place, a = P && P.anchor(P.current(), "clone"); return a ? a.pos : [0, 0, 4]; };
  const homeYaw = () => { const P = window.Place, a = P && P.anchor(P.current(), "clone"); return a ? a.yaw : 0; };
  // (the readout and bodies, slice 2: and limp, down, rolling, crawling,
  // rising: Down's; the crawl's pace is `crawl.speed_mm_s`, the knobs' `crawl`)
  // (standing, 1.6: the passive clone's backing away and the fallback when
  // no walk is given; the fighting clone walks at clone.walk_mm_s, the
  // player's 2.8 since fix-ups call 6. Left at 1.6: `today's` step is
  // pinned by recorded numbers, clone.test.mjs)
  const SPEEDS = [2.8, 0.45, 0.3, 0.2, 0, 0, 0, 0.25, 0]; // m/s by posture
  const TURNS = [Math.PI, Math.PI / 3, Math.PI / 3, Math.PI / 3, 0, 0, 0, Math.PI / 3, 0]; // rad/s by posture
  const ACCEL = 6; // m/s², speeding up and slowing down
  const HYSTERESIS = 0.3; // metres past the range at which it stops backing off
  const GOAL_NEAR = 0.05; // m: within this of its goal it has arrived
  // how far from the centre lines it keeps: 0.6 m from the field's walls
  // (the place's: the old room's at ±12 m)
  const limit0 = () => (window.Place ? window.Place.current().half : 12) - 0.6;
  // (the gun range: a long place's z is held this much farther out)
  const zMore = () => (window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0);
  const STILL_S = 0.5, MIN_GAP_MS = 250;
  const STANDING = 0, KNEELING = 1, SITTING = 2, DRAGGING = 3, CRUMPLED = 4, CRAWLING = 7, RISING = 8;
  // capability bits of a `caps` line (game/src/caps.rs)
  const STAND_LEFT = 2, STAND_RIGHT = 3, CONSCIOUS = 4, ALIVE = 5;
  // a leg cut through keeps its knee (it kneels on the stump) while at least
  // this share of its leg part's voxels are the shin's (below the knee; a
  // whole leg's is about a third); less, it has no knee left (it sits)
  const KNEE_STUMP_SHARE = 0.05;

  // What body `body` holds in `holds` (Net's map "body:hand" → { item,
  // weapon }): { id (the weapon id), weapon (the same), hand ("right" or
  // "left") } for the right hand when it holds a weapon, else the left
  // (planning call 16: the clone's weapon hand), or null; holds not yet
  // told (null), or an item whose weapon is not known, hold nothing.
  // Given `arms` (the arms frame, stage 3D-3, spec section 9), a shield is
  // not its weapon: the right if that holds an item without a plate, else
  // the left if that does, else the hand of a shield (it shoves).
  const weapon = (holds, body = CLONE, arms) => {
    const plated = (h) => !!arms && !!window.Attack.plateOf(arms.weapons && arms.weapons[h.weapon]);
    let shield = null;
    for (const [n, hand] of [[RIGHT, "right"], [1 - RIGHT, "left"]]) {
      const h = holds && holds.get(`${body}:${n}`);
      if (!h || !h.weapon) continue;
      if (!plated(h)) return { id: h.weapon, weapon: h.weapon, hand };
      if (!shield) shield = { id: h.weapon, weapon: h.weapon, hand };
    }
    return shield;
  };

  // The clone's angle set `angles` (from Motion.angles) with the arm of the
  // hand that holds a weapon carrying it while `holds` says it holds one
  // (Attack.apply with no swing and that hand: the carried pose), in place;
  // returns `angles`. Not while it is dragging itself or crumpled (`posture`
  // 3, 4, or going to one), when the arm is left to its posture; the weapon
  // stays in that hand, drawn, for as long as `holds` says so.
  const carries = (holds, posture, body = CLONE, arms) => !!weapon(holds, body, arms) && !((posture | 0) >= DRAGGING);
  // (`row`, optional: the weapon row it holds, for that weapon's carried
  // pose; the sword's guard when not given; `grip`, optional: the hands on
  // it, 1 or 2, Attack.apply's: a blade in two is the two-handed guard)
  // (`body`, optional: whose holds; the clone's when not given; `arms`,
  // optional: the arms rows, so a shield is not its weapon, `weapon`'s rule)
  const arm = (rig, angles, holds, t, posture, row, grip, body = CLONE, arms) => (carries(holds, posture, body, arms) ? window.Attack.apply(rig, angles, null, t, row || undefined, weapon(holds, body, arms).hand, grip) : angles);

  // The clone's angle set after Motion.angles, finished in place for the
  // pose state `s`: its weapon arm (`arm`), the flinch of the last blow
  // (Cut.lean; not while it lies or is going to: a body on the floor does
  // not flinch upright), held to the limits, and its root raised so that
  // nothing is under the floor (Motion.floor). Returns `angles`. With `row`
  // (the weapon row it holds: its grip's shape row, the one-handed
  // spear's `spear-1h`) and `both` (it holds it in both hands), that
  // weapon's carried pose in grip `grip` (1 or 2; absent: the row's own),
  // and its left hand on it while its left hand works (`s.hands[0]`): on
  // the spear's shaft (Attack.twoHands), or under the right hand on a
  // sword's, mace's or morning star's handle (Attack.offHand: style
  // "blade2"; Hands.secondHand).
  // With `swing` (its running swing, Attack.start's; null: none, the above
  // exactly) the arms are the swing's instead, as the player's are
  // (Hands.poseFists: a bare punch rising from the arms as motion has them,
  // kept on `s.bareKept`; the fists' guard not on an arm that does not
  // work, `s.armsWork` [left, right], both when not given), unless it is
  // crumpled (its arms are its posture's), as the player's are. `body`:
  // whose holds (the clone's when not given).
  // With `s.guard` = { aim (Guard.aim's), weight (Guard.weight's) }, weight
  // above 0, no swing and not crumpled: its guard (Attack.guard) in the
  // holding hand on the carried pose, before the give and the second hand
  // (bare-handed or gloved, both forearms, an arm that does not work left
  // hanging: Hands.hang); absent, not a bit changes. `s.guard.hand` and
  // `s.guard.row` (optional: the guarding item's hand and row, Guard.hand's,
  // 3D-1, with `s.guard.grip`, the weapon hand's grip when absent) when
  // another item than the weapon hand's guards; absent, the weapon hand's
  // (`row`). A hand without its row is refused aloud (console.error once).
  // Stage 3D-3: `s.guard.also` (optional: [{ hand, row, grip }]) every
  // further guarding item (both shields), each raised on its own arm;
  // `s.guard.beside` (optional) a swing of the other hand runs and leaves
  // the guard up: the guarding arms raised on top of the swing's pose (the
  // swing's own hand left to it). Absent, not a bit changes.
  // With `arms` (the arms rows, optional) while the body holds two items
  // (Weapons.pair): every held item's carry first, at its own side
  // (Attack.carry, paired; each tired one lower: Hands.lower), then the
  // swing (of `row`, in its own hand) or the guard of the one in use, which
  // poses only its own arm. With one item, or without `arms`, not a bit
  // changes.
  function finish(rig, s, angles, holds, flinch, t, row, both, grip, swing = null, body = CLONE, arms = null) {
    const to = s.posture ? s.posture.to : STANDING;
    const guarding = (!swing || !!(s.guard && s.guard.beside)) && to !== CRUMPLED && !!s.guard && s.guard.weight > 0;
    const also = guarding && Array.isArray(s.guard.also) ? s.guard.also : [];
    const pair = !!arms && to !== CRUMPLED && carries(holds, to, body, arms) && window.Weapons.pair(holds, body) ? window.Weapons.items(holds, body, arms) : null;
    if (pair) carryPair(rig, s, angles, pair, arms, to, guarding ? [s.guard.hand || weapon(holds, body, arms).hand, ...also.map((g) => g.hand)] : null, guarding ? s.guard.weight : 0);
    if (swing && to !== CRUMPLED) {
      const w = weapon(holds, body, arms);
      window.Hands.poseFists(rig, angles, swing, t, row || null, w ? w.hand : undefined, grip, s.bareKept || (s.bareKept = {}), s.armsWork || [true, true], false);
      // (beside the swing: each guarding item's arm but the swing's own)
      if (guarding) window.Attack.guards(rig, angles, [s.guard.hand && s.guard.row ? s.guard : null, ...also].filter((g) => g && g.hand !== swing.hand).map((g) => ({ ...g, grip: g.grip ?? grip })), s.guard.aim, s.guard.weight);
    } else {
      // (the arms as motion has them, kept: a guard of the fists leaves an
      // arm that does not work hanging there)
      const fists = guarding && window.Attack.guardFamily(row || null, grip) === "fists";
      if (fists) window.Hands.keep(angles, s.guardKept || (s.guardKept = {}));
      if (!pair) arm(rig, angles, holds, t, to, row, grip, body, arms);
      // (tired, the carried weapon hangs lower, standing: Hands.lower by its
      // breath, `s.breath`, Hands.carryLow; less as a guard rises)
      if (!pair && s.breath && row && to === STANDING && carries(holds, to, body, arms)) {
        const w = weapon(holds, body, arms), H = window.Hands;
        H.lower(rig, angles, H.carrySide(window.Attack.style(row, grip), w ? w.hand : undefined), H.carryLow(s.breath) * (1 - (guarding ? s.guard.weight : 0)));
      }
      if (guarding) {
        const w = weapon(holds, body, arms), g = s.guard, mine = w ? w.hand : "right";
        // (another hand's guard needs that item's row: without it the
        // weapon hand's guards, and it is said once)
        if (g.hand && !g.row && g.hand !== mine) loudOnce(`Clone.finish: s.guard.hand "${g.hand}" given without s.guard.row; guarding with the ${mine} hand's item`);
        // (two shields: each before its own side, Attack.guards)
        if (g.hand && g.row) window.Attack.guards(rig, angles, [g, ...also].map((o) => ({ ...o, grip: o.grip ?? grip })), g.aim, g.weight);
        else {
          window.Attack.guard(rig, angles, row || null, mine, grip, s.guard.aim, s.guard.weight);
          for (const o of also) window.Attack.guard(rig, angles, o.row, o.hand, o.grip ?? grip, g.aim, g.weight);
        }
        if (fists) window.Hands.hang(angles, s.guardKept, s.armsWork || [true, true]);
      }
    }
    // (the live weapon, the force model's slice 1: `s.live` = { hand, yaw,
    // pitch } (Live.offset), the weapon arm turned by how far its weapon
    // trails, with no swing running and not crumpled: Attack.lagArm;
    // absent, not a bit changed)
    if (s.live && !swing && to !== CRUMPLED && row) window.Attack.lagArm(rig, angles, s.live.hand, s.live.yaw, s.live.pitch);
    // (the flail, slice 2: `s.spin` = { hand, yaw, pitch }, the chain's
    // pull on the arm, main.js's flailPull; absent, not a bit changed)
    if (s.spin && to !== CRUMPLED && row) window.Attack.lagArm(rig, angles, s.spin.hand, s.spin.yaw, s.spin.pitch);
    // (a clash's give, `s.give` = { dir, amount (Bout.giving's), metres
    // (clash.give_mm) }: the weapon arm pushed along the knock, before a
    // second hand follows it; none, not a bit changed: Attack.give; not
    // while it is crumpled, when its arms are its posture's)
    // (`s.give.hand` and `s.give.row`, optional, 3D-1: the met item's hand
    // and row when the body holds two; absent, as before)
    if (s.give && (s.give.row || row) && to !== CRUMPLED) {
      const w = weapon(holds, body, arms);
      window.Attack.give(rig, angles, s.give.row || row, s.give.hand || (swing ? swing.hand : w ? w.hand : undefined), { yaw: s.yaw, pitch: angles.pitch, roll: angles.roll }, s.give.dir, s.give.amount, s.give.metres);
    }
    if (row && both && carries(holds, to, body, arms) && !(s.hands && !s.hands[0])) {
      window.Rig.clamp(rig, angles);
      if (window.Attack.style(row, grip) === "blade2") window.Attack.offHand(rig, angles, row, s.offHold || (s.offHold = {}), t);
      else window.Attack.twoHands(rig, angles, row, s.leftHold || (s.leftHold = {}), t);
    } else s.offHold = undefined; // (taken up again with a fresh hold: eased on)
    if (to < DRAGGING) window.Cut.lean(flinch, t, angles);
    window.Rig.clamp(rig, angles);
    return window.Motion.floor(rig, s, angles);
  }

  // A message said once (console.error): a call that cannot be done right.
  const said = new Set();
  function loudOnce(message) {
    if (said.has(message)) return;
    said.add(message);
    console.error(message);
  }

  // A pair's carries (`items`, Weapons.items's, two entries) on `angles`:
  // each at its own side (Attack.carry, paired), each tired one lower
  // standing (`s.breath`: Hands.lower by Hands.carryLow; the guarding
  // hand's, `guardHand`, or each of a list of them, less by `guardW` as
  // its guard rises, as the lone carry's).
  function carryPair(rig, s, angles, items, arms, to, guardHand, guardW) {
    const { Attack, Hands } = window;
    for (const e of items) {
      const r = Attack.rowFor(arms.weapons, e.weapon, e.grip);
      if (!r) { loudOnce(`Clone.finish: no row for "${e.weapon}" in the arms rows; its carry is not posed`); continue; }
      Attack.carry(rig, angles, r, e.hand, e.grip, true);
      const guards = Array.isArray(guardHand) ? guardHand.includes(e.hand) : e.hand === guardHand;
      if (s.breath && to === STANDING) Hands.lower(rig, angles, Hands.carrySide(Attack.style(r, e.grip), e.hand), Hands.carryLow(s.breath) * (1 - (guards ? guardW : 0)));
    }
  }

  // What the bodies hold as shown (`shown`, Net's holds map) and a `holds`
  // frame waiting for a running cut's reveal (`waiting`): a sword a strike
  // makes the clone let go leaves its hand with that reveal, as its
  // capabilities do, so until then it is carried (and a dropped one starts
  // where it was carried). Only the clone's (body `gated`) hands wait: any
  // other body's (the player's own, changed by a swap) are shown at once.
  // `gated` is one body id or a Set of them (the bodies a running cut
  // strikes: Bout.heldBodies).
  // `holdsArrive` takes a frame (all of it at once when no cut runs),
  // `holdsReveal` shows what waited. Both return the record.
  const holdsGate = (shown = null) => ({ shown, waiting: null });
  function holdsArrive(g, next, cutRunning, gated = 2) {
    if (!cutRunning || !next) { g.shown = next; g.waiting = null; return g; }
    g.waiting = next;
    // the others' hands now, the gated bodies' as shown until the reveal
    const bodies = gated instanceof Set ? gated : new Set([gated]), shown = new Map();
    const isGated = (k) => bodies.has(Number(k.slice(0, k.indexOf(":"))));
    for (const [k, v] of next) if (!isGated(k)) shown.set(k, v);
    if (g.shown) for (const [k, v] of g.shown) if (isGated(k)) shown.set(k, v);
    g.shown = shown;
    return g;
  }
  function holdsReveal(g) {
    if (g.waiting) g.shown = g.waiting;
    g.waiting = null;
    return g;
  }

  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); // to [−π, π]
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

  // A clone at home, standing; it tells the server nothing until its stored
  // place is known (`restore`).
  function create() {
    const s = {
      pos: home().slice(), yaw: homeYaw(), pitch: 0, roll: 0, posture: STANDING, v: 0, speed: 0, travel: [0, 1], stride: 0, backing: false,
      dash: null, dashes: 0, coast: null,
      still: 0, known: false, sent: null, sentPosture: STANDING, sentAt: -Infinity,
    };
    return s;
  }

  // Moves the clone on by `dt` seconds: `player` is the player's position
  // (world, or null), `posture` the clone's now (0..4), `knobs` { evade
  // (boolean), range (m) }, `env` (optional) { limit (m from the centre
  // lines) }. Returns { pos, yaw, speed (m/s, as moved), travel ([x, z]: the
  // unit direction moved, in the body frame, +x left, +z front) }.
  // With a `goal` key in `knobs` ({ goal [x, z] | null, face yaw | null, walk
  // m/s standing }; the mind's) it does not evade: it turns toward `face` at
  // its posture's turn rate and walks to `goal` (at `walk` standing, its
  // posture's SPEEDS down), easing in and out, stopping within GOAL_NEAR.
  // `order` (optional; T's): { dash (start the test dash), boostScale, down,
  // toward (stage 3E-4: at the player, not away) }
  // (see the header); absent, or asking nothing, the step is as before.
  function step(s, dt, player, posture, knobs, env, order) {
    const limit = env && Number.isFinite(env.limit) ? env.limit : limit0();
    s.posture = posture;
    if (s.dash && (posture !== STANDING || (order && order.down))) endDash(s, false);
    if (order && order.dash && !order.down && !s.dash && posture === STANDING) startDash(s, player, order.boostScale, order.toward);
    if (s.dash) return dashing(s, dt, player, posture, knobs, limit);
    if ("goal" in knobs) return approach(s, dt, posture, knobs, limit);
    const on = !!knobs.evade && !!player;
    let dx = 0, dz = 0, dist = Infinity;
    if (player) {
      dx = s.pos[0] - player[0];
      dz = s.pos[2] - player[2];
      dist = Math.hypot(dx, dz);
    }
    const yaw0 = s.yaw;
    // facing the player: forward [−sin yaw, −cos yaw] along −(dx, dz)
    if (on && dist > 1e-6) {
      const want = Math.atan2(dx, dz), most = TURNS[posture] * dt;
      s.yaw = wrap(s.yaw + clamp(wrap(want - s.yaw), -most, most));
    }
    if (!on) s.backing = false;
    else if (dist < knobs.range) s.backing = true;
    else if (dist > knobs.range + HYSTERESIS) s.backing = false;
    const target = s.backing ? SPEEDS[posture] : 0;
    s.v = Math.max(0, s.v + clamp(target - s.v, -ACCEL * dt, ACCEL * dt));
    const v0 = s.v;
    let mx = 0, mz = 0;
    if (s.v > 0 && dist > 1e-6 && Number.isFinite(dist)) {
      // straight away from the player, held off the walls (sliding along them)
      const nx = clamp(s.pos[0] + (dx / dist) * s.v * dt, -limit, limit);
      const nz = clamp(s.pos[2] + (dz / dist) * s.v * dt, -limit - zMore(), limit + zMore());
      mx = nx - s.pos[0];
      mz = nz - s.pos[2];
      s.pos[0] = nx;
      s.pos[2] = nz;
    }
    // held fast (in a corner) it banks no speed: it eases away once free,
    // not off at full speed (sliding along a wall it keeps its pace)
    if (v0 > 0 && dt > 0 && Math.hypot(mx, mz) < 1e-4 * v0 * dt) s.v = 0;
    if (s.coast) { const c = slide(s, dt, limit); mx += c[0]; mz += c[1]; } // (after a dash)
    const moved = Math.hypot(mx, mz);
    s.speed = dt > 0 ? moved / dt : 0;
    s.stride += moved;
    if (moved > 1e-9) {
      const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
      s.travel = [(-cy * mx + sy * mz) / moved, (-sy * mx - cy * mz) / moved];
    }
    if (moved > 1e-5 || Math.abs(wrap(s.yaw - yaw0)) > 1e-5) s.still = 0;
    else s.still += dt;
    return { pos: s.pos, yaw: s.yaw, speed: s.speed, travel: s.travel };
  }

  // `step` with a goal (see there).
  function approach(s, dt, posture, knobs, limit) {
    const yaw0 = s.yaw;
    if (Number.isFinite(knobs.face)) {
      // (standing, `turn` rad/s when told: the fighting clone's, the body the
      // player drives's turn limit, Overhead's over_turn: clone fix 3)
      const most = (posture === STANDING && Number.isFinite(knobs.turn) ? knobs.turn : TURNS[posture]) * dt;
      s.yaw = wrap(s.yaw + clamp(wrap(knobs.face - s.yaw), -most, most));
    }
    s.backing = false;
    const g = knobs.goal;
    const gx = g ? g[0] - s.pos[0] : 0, gz = g ? g[1] - s.pos[2] : 0, left = Math.hypot(gx, gz);
    const top = posture === STANDING ? (Number.isFinite(knobs.walk) ? knobs.walk : SPEEDS[STANDING]) : posture === CRAWLING && Number.isFinite(knobs.crawl) ? knobs.crawl : SPEEDS[posture] || 0;
    // slowing so that it comes to rest at the goal (v² = 2·ACCEL·distance)
    const target = g && left > GOAL_NEAR ? Math.min(top, Math.sqrt(2 * ACCEL * (left - GOAL_NEAR / 2))) : 0;
    s.v = Math.max(0, s.v + clamp(target - s.v, -ACCEL * dt, ACCEL * dt));
    const v0 = s.v;
    let mx = 0, mz = 0;
    if (s.v > 0 && left > 1e-9) {
      const run = Math.min(s.v * dt, left);
      const nx = clamp(s.pos[0] + (gx / left) * run, -limit, limit);
      const nz = clamp(s.pos[2] + (gz / left) * run, -limit - zMore(), limit + zMore());
      mx = nx - s.pos[0];
      mz = nz - s.pos[2];
      s.pos[0] = nx;
      s.pos[2] = nz;
    }
    if (v0 > 0 && dt > 0 && Math.hypot(mx, mz) < 1e-4 * v0 * dt) s.v = 0; // held fast (a goal past the wall)
    if (s.coast) { const c = slide(s, dt, limit); mx += c[0]; mz += c[1]; } // (after a dash)
    const moved = Math.hypot(mx, mz);
    s.speed = dt > 0 ? moved / dt : 0;
    s.stride += moved;
    if (moved > 1e-9) {
      const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
      s.travel = [(-cy * mx + sy * mz) / moved, (-sy * mx - cy * mz) / moved];
    }
    if (moved > 1e-5 || Math.abs(wrap(s.yaw - yaw0)) > 1e-5) s.still = 0;
    else s.still += dt;
    return { pos: s.pos, yaw: s.yaw, speed: s.speed, travel: s.travel };
  }

  // ---- the test dash (see the header) ----
  // (its speed, length and exit are the player's dash's: Move.dashSpeed,
  // dashLeft, dashOver, dashExit)
  const SLID = 0.01; // m/s: slower, its slide is over
  function startDash(s, player, boostScale, toward) {
    const px = player ? s.pos[0] - player[0] : 0, pz = player ? s.pos[2] - player[2] : 0, d = Math.hypot(px, pz);
    // away from the player; none (or on it): straight back from its facing;
    // `toward` (stage 3E-4, the clever clone's lunge): at the player instead
    const k = toward && d > 1e-6 ? -1 : 1;
    const dir = d > 1e-6 ? [k * px / d, k * pz / d] : [Math.sin(s.yaw), Math.cos(s.yaw)];
    s.dash = { elapsed: 0, dir, speed: window.Move.dashSpeed(boostScale), prior: Number.isFinite(s.speed) ? s.speed : 0 };
    s.dashes++;
    s.v = 0;
    s.backing = false;
    s.coast = null;
  }
  // Over: run out (`whole`), it slides on at the most of BOOST_EXIT and what
  // it had going in (Move's exit); cut short, it stops.
  function endDash(s, whole) {
    const d = s.dash;
    s.dash = null;
    const out = whole ? window.Move.dashExit(d.speed, d.prior) : 0;
    s.coast = out > SLID ? { v: [d.dir[0] * out, 0, d.dir[1] * out] } : null;
  }
  // A frame of its slide: Move's friction, then on along it, held off the
  // walls (a wall met takes that way's speed). Returns the move [x, z].
  function slide(s, dt, limit) {
    const c = s.coast;
    window.Move.friction(c, dt);
    if (!(Math.hypot(c.v[0], c.v[2]) > SLID)) { s.coast = null; return [0, 0]; }
    const wx = s.pos[0] + c.v[0] * dt, wz = s.pos[2] + c.v[2] * dt;
    const nx = clamp(wx, -limit, limit), nz = clamp(wz, -limit - zMore(), limit + zMore());
    if (nx !== wx) c.v[0] = 0;
    if (nz !== wz) c.v[2] = 0;
    const m = [nx - s.pos[0], nz - s.pos[2]];
    s.pos[0] = nx;
    s.pos[2] = nz;
    return m;
  }
  // `step` while a dash runs: turned as its mode turns it (to `face` with a
  // goal; to the player evading), moved along the dash for what is left of
  // BOOST_MS in this frame, held off the walls.
  function dashing(s, dt, player, posture, knobs, limit) {
    const yaw0 = s.yaw, most = ("goal" in knobs && posture === STANDING && Number.isFinite(knobs.turn) ? knobs.turn : TURNS[posture]) * dt;
    let want = null;
    if ("goal" in knobs) want = Number.isFinite(knobs.face) ? knobs.face : null;
    else if (knobs.evade && player && Math.hypot(s.pos[0] - player[0], s.pos[2] - player[2]) > 1e-6) want = Math.atan2(s.pos[0] - player[0], s.pos[2] - player[2]);
    if (want !== null) s.yaw = wrap(s.yaw + clamp(wrap(want - s.yaw), -most, most));
    const d = s.dash, M = window.Move;
    const travel = M.dashLeft(d.elapsed, dt);
    const nx = clamp(s.pos[0] + d.dir[0] * d.speed * travel, -limit, limit);
    const nz = clamp(s.pos[2] + d.dir[1] * d.speed * travel, -limit - zMore(), limit + zMore());
    const mx = nx - s.pos[0], mz = nz - s.pos[2];
    s.pos[0] = nx;
    s.pos[2] = nz;
    d.elapsed += travel * 1000;
    if (M.dashOver(d.elapsed)) endDash(s, true);
    const moved = Math.hypot(mx, mz);
    s.speed = dt > 0 ? moved / dt : 0;
    s.stride += moved;
    if (moved > 1e-9) {
      const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
      s.travel = [(-cy * mx + sy * mz) / moved, (-sy * mx - cy * mz) / moved];
    }
    if (moved > 1e-5 || Math.abs(wrap(s.yaw - yaw0)) > 1e-5) s.still = 0;
    else s.still += dt;
    return { pos: s.pos, yaw: s.yaw, speed: s.speed, travel: s.travel };
  }

  // The `stance` line for where the clone is now: its place, heading, the
  // tilt of its settled posture (`pitch`, `roll`, radians: what main last
  // drew once the posture's blend was done) and posture.
  function line(s) {
    const int = (v) => Math.round(v) || 0;
    return ["stance", s.body || CLONE, int(s.pos[0] * 1000), int(s.pos[1] * 1000), int(s.pos[2] * 1000), int(wrap(s.yaw) * 1000),
      int(wrap(s.pitch || 0) * 1000), int(wrap(s.roll || 0) * 1000), s.posture].join(" ");
  }

  // The `stance` line to send now (`now` ms), or null: once the place is
  // known, when it differs from the last sent and either the clone has been
  // still for STILL_S or its posture changed, and MIN_GAP_MS after the last.
  function report(s, now) {
    if (!s.known) return null;
    if (s.posture === s.sentPosture && s.still < STILL_S - 1e-9) return null;
    if (now - s.sentAt < MIN_GAP_MS) return null;
    const l = line(s);
    return l === s.sent ? null : l;
  }

  // `l` (from report) went at `now` (ms).
  function sent(s, l, now) {
    s.sent = l;
    s.sentPosture = Number(l.split(" ")[8]);
    s.sentAt = now;
  }

  // Back to the stored stance `entry` ({ pos (mm), yaw (mrad), posture },
  // as Net decodes it), or home standing when null; that is what the server
  // already has, so nothing is sent until it changes.
  function restore(s, entry) {
    if (entry) {
      for (let k = 0; k < 3; k++) s.pos[k] = entry.pos[k] / 1000;
      s.yaw = wrap(entry.yaw / 1000);
      s.pitch = wrap((entry.pitch || 0) / 1000);
      s.roll = wrap((entry.roll || 0) / 1000);
      s.posture = entry.posture >= STANDING && entry.posture <= RISING ? entry.posture : STANDING;
    } else {
      const h = home();
      for (let k = 0; k < 3; k++) s.pos[k] = h[k];
      s.yaw = homeYaw();
      s.pitch = s.roll = 0;
      s.posture = STANDING;
    }
    s.v = s.speed = 0;
    s.backing = false;
    s.dash = s.coast = null; // (a dash or slide running is forgotten; the count stands)
    s.still = 0;
    s.known = true;
    s.sent = line(s);
    s.sentPosture = s.posture;
  }

  // The R key: home, standing, facing the player's spawn (the server forgets
  // its stance).
  const reset = (s) => restore(s, null);

  // What is left of each leg in a voxel set's voxels (`voxels`: { part, y },
  // cell y part-local) with the skin's knee splits (Rig.skin): { left,
  // right }, each { thigh, shin, foot } voxel counts. The leg part's voxels
  // below its knee plane are the shin's.
  function legs(voxels, skin, anatomyIds) {
    const ids = anatomyIds || DEFAULT_IDS;
    const out = {}, by = new Map();
    for (const side of ["left", "right"]) {
      const leg = ids.indexOf(`${side}-leg`), foot = ids.indexOf(`${side}-foot`);
      const split = skin.splits.find((sp) => sp.part === leg);
      out[side] = { thigh: 0, shin: 0, foot: 0 };
      by.set(leg, { count: out[side], below: split ? split.below : -Infinity, leg: true });
      by.set(foot, { count: out[side], leg: false });
    }
    for (const v of voxels) {
      const b = by.get(v.part);
      if (!b) continue;
      if (!b.leg) b.count.foot++;
      else if (v.y < b.below) b.count.shin++;
      else b.count.thigh++;
    }
    return out;
  }
  const DEFAULT_IDS = [
    "head", "neck", "torso", "hips", "upper-left-arm", "lower-left-arm", "left-hand", "left-fingers",
    "upper-right-arm", "lower-right-arm", "right-hand", "right-fingers", "left-leg", "left-foot", "right-leg", "right-foot",
  ];

  // The posture from the `caps` entry ({ caps } bits; null: all able) and
  // `legs` (from `legs`; null: whole): crumpled when not alive or not
  // conscious; else by the legs that can stand on a foot: both, standing;
  // neither, dragging; one, kneeling if the other was lost below the knee
  // (it keeps a knee) or merely cannot stand, sitting if it was lost above.
  function posture(caps, legsLeft) {
    const has = (bit) => !caps || ((caps.caps >> bit) & 1) === 1;
    if (!has(ALIVE) || !has(CONSCIOUS)) return CRUMPLED;
    const [left, right] = legSides(caps, legsLeft);
    if (left.usable && right.usable) return STANDING;
    if (!left.usable && !right.usable) return DRAGGING;
    return (left.usable ? right : left).above ? SITTING : KNEELING;
  }
  // Per leg (left, right): { usable (it stands on its foot), above (lost
  // with no knee left) }.
  function legSides(caps, legsLeft) {
    const has = (bit) => !caps || ((caps.caps >> bit) & 1) === 1;
    const side = (name, bit) => {
      const l = legsLeft && legsLeft[name];
      const lost = !!l && l.foot === 0;
      const knee = !l || l.shin >= KNEE_STUMP_SHARE * (l.shin + l.thigh) && l.shin > 0;
      return { usable: has(bit) && !lost, above: lost && !knee };
    };
    return [side("left", STAND_LEFT), side("right", STAND_RIGHT)];
  }
  // The side (0 left, 1 right) of the leg it cannot stand on when it stands
  // on one (kneeling, sitting); 0 otherwise.
  function lameSide(caps, legsLeft) {
    const [left, right] = legSides(caps, legsLeft);
    return left.usable && !right.usable ? 1 : 0;
  }

  // The clone (or body `body`) as a strike's target: its pose as drawn,
  // `root` ({ pos, yaw, pitch, roll }: Motion.root; without it, its place
  // untilted) and the angle set `angles` (with its lift).
  const target = (s, angles, root, body = CLONE) => ({
    body,
    pose: root
      ? { pos: root.pos.slice(), yaw: root.yaw, pitch: root.pitch || 0, roll: root.roll || 0, angles }
      : { pos: s.pos, yaw: s.yaw, pitch: 0, roll: 0, angles },
  });

  // N (a testing aid, stage 3D-3): the clone steps through five loadouts,
  // what its left hand holds beside the sword in its right: the round
  // shield (the start) → the kite shield → the buckler (stage 3D-3b) → the
  // dagger → nothing → the round shield again. `loadoutStep(holds, rack)` (Net's holds map, the rack's
  // place → { item, weapon } | null) is the next step that can be made:
  // { line (`swap 2 rack <place> 0`, taking that loadout's item from its
  // rack place into the left hand, what it held going home; or `put 2 0
  // home`), note (the loadout, as the HUD's top line names it), item (the
  // item a swap asks for, Rack.swapSent's; null for a put) }. A loadout
  // whose item is not on the rack (the player has it) is skipped to the
  // next that can be made, and the note says so; null when none can.
  const LOADOUTS = ["round-shield", "kite-shield", "buckler", "dagger", null];
  function loadoutStep(holds, rack, body = CLONE) {
    const R = window.Rack, left = holds && holds.get(`${body}:0`), right = holds && holds.get(`${body}:1`);
    // (an item in both hands is not the left's own)
    const own = left && left.weapon && !(right && right.item === left.item) ? left : null;
    const now = own ? own.weapon : null, at = LOADOUTS.indexOf(now), n = LOADOUTS.length;
    const head = `clone: ${right && right.weapon ? R.name(right.weapon) : "nothing"}`, skipped = [];
    const note = (w) => `${w ? `${head} + ${R.name(w)}` : head}${skipped.length ? ` (no ${skipped.map(R.name).join(", no ")} on the rack)` : ""}`;
    for (let k = 1; k <= n; k++) {
      const want = LOADOUTS[(((at + k) % n) + n) % n];
      if (want === now && !(want === null && own)) break; // (round to where it is)
      if (want === null) return { line: R.putLine("left", true, body), note: note(null), item: null };
      let place = null;
      if (rack) for (const [p, v] of rack) if (v && v.weapon === want && place === null) place = { p, item: v.item };
      if (!place) { skipped.push(want); continue; }
      return { line: R.line({ kind: "rack", place: place.p }, body, "left"), note: note(want), item: place.item };
    }
    return null;
  }
  // The hand body `body`'s order swings (main.js's clone swings): none
  // (undefined) when it holds nothing or wears its weapon (`worn`: the
  // gloves, either fist); else the order's `hand` ("left" or "right") when
  // it names one, else its weapon's hand (`weapon`'s rule with `arms`).
  function handFor(holds, arms, worn, hand, body = CLONE) {
    const w = weapon(holds, body, arms);
    if (!w || worn) return undefined;
    return hand === "left" || hand === "right" ? hand : w.hand;
  }
  // What N asks for now (main.js's cloneLoadout): `connected` false, an
  // { error } and nothing sent; not allowed by the rack's rule (Rack.allowed:
  // a panel open, `panel`, or the clone mid-swing, `swinging`), null:
  // nothing sent and no note; else loadoutStep's step to send, or { note }
  // alone when no other loadout can be made.
  function loadoutOrder({ holds, rack, panel, swinging, connected }) {
    if (!connected) return { error: "not connected: the clone's loadout was not changed" };
    if (!window.Rack.allowed(panel, swinging, connected)) return null;
    return loadoutStep(holds, rack) || { note: "clone: no other loadout on the rack" };
  }
  // The loadout's note (`note`: { text, since, item }) once the server has
  // refused the clone's swap `refused` (Rack.swapRefused's): withdrawn when
  // it was that swap's (the loadout it named was not made), else kept.
  const loadoutKept = (note, refused) => (note && refused && refused.owner === CLONE && note.item !== null && note.item !== undefined && note.item === refused.item ? null : note);

  return {
    loadoutStep, loadoutOrder, loadoutKept, handFor, LOADOUTS,
    weapon, carries, arm, finish, holdsGate, holdsArrive, holdsReveal, create, step, line, report, sent, restore, reset, legs, posture, lameSide, target,
    get HOME() { return home(); }, get HOME_YAW() { return homeYaw(); }, SPEEDS, get LIMIT() { return limit0(); }, STANDING, KNEELING, SITTING, DRAGGING, CRUMPLED,
  };
})();
