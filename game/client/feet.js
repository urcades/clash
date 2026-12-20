// The clever clone's feet (stage 3E-1, first slice; design section 7): a
// careful duelist's footwork laid over the plain mind (Mind.decide), which
// still chooses every blow, the rest, the take and everything against a
// downed foe. Pure: it reads `view` (Bout.view's), keeps its own small
// memory `f`, and asks `rng` for chance.
//
//   Feet.create() → f { phase "hold"|"in"|"out", until, side, sideUntil, inAt }
//   Feet.decide(f, m, view, knobs, now, rng) → Mind.decide's decision, with
//     its `goal` and `attack` replaced by the feet's, and two more keys:
//     `pace` (m/s, the most it walks this frame; null: its full walk) and
//     `intent` (the phase). `knobs.mind` 0 (or the dials not yet told by
//     the tuning frame): exactly Mind.decide's decision, nothing added.
//   Feet.strike(reach, radii), Feet.hold(yourReach, strike, knobs),
//   Feet.dials(knobs), Feet.inside([x, z]): the figures below.
//
// The measure, from both reaches (Bout.view's `self.reach` and
// `other.reach`, each measured from the held row's own swing, never its
// name): its striking distance is STRIKE of its own reach (never inside the
// two radii); its holding distance is the player's reach plus a margin, or
// its striking distance if that is longer. Holding, it stands on that ring
// facing the player, circles round it slowly toward the player's back (the
// side away from where they face, BACK_PREF of the time; re-chosen every
// TURN_MS), gives ground at its full walk when the player comes in past a
// band, follows unhurried when they back off. After a dwell, its pause
// over, it steps in to its striking distance at its full walk, the plain
// mind's blow goes, and once the swing runs it steps back out to the ring.
// A player who walks inside its striking distance while it holds is struck
// as the plain mind would. Its goals stay WALL_KEEP inside Clone.LIMIT and
// off the rack: near a wall a retreat turns into a sideways step round the
// ring, and the circling side flips.
//
// The dials (tuning knobs clone.skill 0..10 and clone.bold_pm 0..1, design
// section 5) act here only on what the feet use: a bolder or more skilled
// clone holds nearer (the margin), steps in sooner (the dwell); a bolder
// one lets the player further in before it gives ground, a skilled one
// less far (the band).
//
// Stage 3E, the second slice (see the block above `hurt` below): disarmed
// with a hand that grasps, it goes round the player for a weapon it can
// take (the floor's or the rack's) and takes it (`take`, `takeHand`,
// `takeFrom` "floor"|"rack", `takeItem`); badly hurt (Feet.hurt, ×
// clone.fear_pm as knobs.fear) it holds farther, gives ground sooner, steps
// in less and only when the player is open, keeps its hurt side away and
// avoids corners; helpless (no hand grasps, or disarmed with nothing to
// take and HELPLESS_HURT hurt) it keeps as far from the player as it can
// and never strikes. `intent` adds "rearm", "evade", "helpless"; `mode`
// is "fight", "evade", "rearm" or "helpless" (the HUD's note).
window.Feet = (() => {
  // of its reach: where its blow lands deep, not at the tip (design 7's start)
  const STRIKE = 0.7;
  // m past the player's reach it holds at default dials (design 7's start)
  const MEASURE = 0.2;
  // ms it circles between step-ins, at default dials × 1/0.9 (plan call 10)
  const DWELL_MS = [1000, 2500];
  // ms a circling side is kept (plan call 11)
  const TURN_MS = [3000, 6000];
  // the chance it circles toward the player's back rather than away
  const BACK_PREF = 0.75;
  // rad round the ring its circling goal lies ahead of it (a steady walk)
  const ARC = 0.35;
  // rad more round the ring tried, each, when a goal is past a wall
  const ARC_MORE = 0.6;
  // m/s: circling, and following a player who backs off (unhurried)
  const CIRCLE_PACE = 0.6, FOLLOW_PACE = 1.0;
  // m past its ring beyond which it closes at its full walk
  const FAR = 2;
  // m round its ring within which it circles; outside it walks straight
  const RING = 1;
  // m the player may come inside its ring before it gives ground, at full
  // boldness and skill 5 (× boldness)
  const GIVE = 0.3;
  // ms: a step in that has thrown no blow gives up and steps out
  const IN_MS = 1500;
  // m past its striking distance a blow still goes while stepping in
  const STRIKE_SLACK = 0.15;
  // of its reach, the most a blade's blow goes past the stand it chose
  const STAND_SLACK = 0.06;
  // m inside Clone.LIMIT its goals stay (it never steps into a wall)
  const WALL_KEEP = 0.5;
  // m off a rack's wall, and past the rack's ends, its goals stay (each
  // rack's: the player's on the −z wall, the clone's on the +z: stage 3E-5)
  const RACK_KEEP = 1.5, RACK_SIDE = 0.6;
  // the player's rack's wall (Rack's WALL_Z: the place's, the arena, slice
  // 1); the clone's is its negative
  const wallZ = () => (window.Rack ? window.Rack.WALL_Z : -12);

  // Stage 3E-2 (design 6.5): boldness each weakening of the player it sees
  // adds, for its feet; at PRESS_BOLD it stops stepping out and presses
  // (at the default 0.4, two weakenings)
  const WEAK_BOLD = 0.2, PRESS_BOLD = 0.8;
  // m from its place beside a lying body at which it strikes
  const DOWN_ARRIVE = 0.2;
  // ms a blow chosen for a player who walked in is kept before it chooses again
  const REPLAN_MS = 400;
  const create = () => ({ phase: "hold", until: null, side: 0, sideUntil: 0, inAt: 0, want: null, round: 0, refuge: null, help: null, blow: null, near: null, struck: null, aimed: null });

  // The dials in play: skill 0..10, boldness 0..1, and the factors they set.
  function dials(knobs) {
    const skill = Math.min(10, Math.max(0, Number(knobs.skill))), bold = Math.min(1, Math.max(0, Number(knobs.bold)));
    // 1.2 at skill 0, 1 at 5, 0.8 at 10: what skill does to each figure
    const sf = 1.2 - 0.04 * skill;
    return { skill, bold, margin: MEASURE * (1.4 - bold) * sf, band: GIVE * bold * sf, dwell: (1.3 - bold) * sf };
  }
  const told = (knobs) => !!knobs && Number(knobs.mind) > 0 && Number.isFinite(Number(knobs.skill)) && Number.isFinite(Number(knobs.bold));

  const strike = (reach, radii) => Math.max(STRIKE * reach, radii);
  const hold = (yourReach, strikeAt, knobs) => Math.max(yourReach + dials(knobs).margin, strikeAt);

  // the racks' span along their walls (x), from Rack's places (the two
  // racks are mirrored: one span)
  function rackSpan() {
    // (the Tower's world: a shop's and the Pit's pegs hang anywhere in a
    // town, not on a room's two walls: no rack span to keep off)
    if (window.Rack.shopMode && window.Rack.shopMode()) return [1e9, -1e9];
    const xs = window.Rack.places().filter((p) => p.place < window.Rack.ROW).map((p) => p.pos[0]); // (the first row's: the second row's came after)
    return [Math.min(...xs) - RACK_SIDE, Math.max(...xs) + RACK_SIDE];
  }
  const room = () => window.Clone.LIMIT - WALL_KEEP;
  const zMore = () => (window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0); // (the gun range: a long place's z reaches farther)
  function inside(p) {
    const r = room();
    if (Math.abs(p[0]) > r || Math.abs(p[1]) > r + zMore()) return false;
    const [x0, x1] = rackSpan();
    return !(p[0] >= x0 && p[0] <= x1 && (p[1] < wallZ() + RACK_KEEP || p[1] > -wallZ() - RACK_KEEP));
  }
  // (slice 5f: the room's figures for the core: [half-width, the racks'
  // span along their walls, the rack wall's z])
  const roomOf = () => [room(), ...rackSpan(), wallZ(), zMore()];
  // `p` brought inside: into the room, then off the rack
  function keep(p) {
    const r = room(), rz = r + zMore(), q = [Math.max(-r, Math.min(r, p[0])), Math.max(-rz, Math.min(rz, p[1]))];
    const [x0, x1] = rackSpan();
    if (q[0] >= x0 && q[0] <= x1 && q[1] < wallZ() + RACK_KEEP) q[1] = wallZ() + RACK_KEEP;
    if (q[0] >= x0 && q[0] <= x1 && q[1] > -wallZ() - RACK_KEEP) q[1] = -wallZ() - RACK_KEEP;
    return q;
  }


  // (slice 5n: how hurt, how careful, what it could take, the step-in,
  // re-arming, being helpless and the blade's footwork are the shared
  // core's: crates/core/src/feet.rs, which keeps its own copies of the
  // figures here; the page hands it the room, the racks' stands, the
  // take's reaches and the blade's own view)
  const C = () => window.Core;

  // ---- stage 3E, the second slice: re-arming, being hurt, helpless ----
  //
  // How hurt (Feet.hurt(body) → { hurt 0..1000, side "left"|"right"|null }),
  // from what the browser knows of the clone's body (`self.body`, main.js's:
  // { caps, parts, names, breaks, wounds, lungsPm }, each optional):
  //   each hand that cannot grasp HURT_HAND; each eye lost HURT_EYE; each
  //   leg that cannot stand HURT_LEG, else its worst break (a segment of the
  //   leg or foot) HURT_LEG_BROKEN broken, HURT_LEG_CRACKED cracked; each of
  //   the head, neck, torso and hips disabled HURT_TRUNK; the wounds still
  //   bleeding, each HURT_BLEED × its size (of BLEED_FULL voxels, at most 1)
  //   × how fresh it is (exp(−age / BLEED_FADE_MS)), twice for a severing,
  //   HURT_BLEED_MOST in all; and HURT_LUNGS per mille of lungs lost. At most
  //   1000. Its hurt side: the side with more of a hand that cannot grasp and
  //   an eye lost (null: even).
  const hurt = (body) => C().call("feet_fn", ["hurt", body], 4);

  // The ladder, slice 4: its temper in the ring. Its boldness moves with
  // the fight as it sees it: up with its size (frame and muscle) against
  // the player's, its reach against theirs, more armour pieces on it than
  // on them; down with its hurt (Feet.hurt's, 0..1000) and its wind spent
  // (strength 0..1, 1 fresh). `base`: clone.bold_pm's (0..1). Pure.
  //   t = { mine: { frame, muscle }, yours: { frame, muscle }, reach: [mine, yours],
  //         suit: [mine, yours] (pieces worn), hurt, wind }
  const TEMPER_SIZE = 0.3, TEMPER_REACH = 0.15, TEMPER_SUIT = 0.15, TEMPER_HURT = 0.5, TEMPER_WIND = 0.25;
  function temper(base, t) {
    const clamp = (v, a) => Math.max(-a, Math.min(a, v));
    const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
    const size = (f) => (num(f && f.frame, 1000) + num(f && f.muscle, 1000)) / 2;
    const mine = size(t.mine), yours = Math.max(1, size(t.yours));
    let b = num(base, 0.4);
    b += clamp((mine / yours - 1) * 2 * TEMPER_SIZE, TEMPER_SIZE);
    const r = t.reach || [], rm = num(r[0], NaN), ry = num(r[1], NaN);
    if (Number.isFinite(rm) && Number.isFinite(ry)) b += clamp(((rm - ry) / Math.max(0.5, ry)) * TEMPER_REACH * 2, TEMPER_REACH);
    const sp = t.suit || [];
    b += clamp(((num(sp[0], 0) - num(sp[1], 0)) / 8) * TEMPER_SUIT, TEMPER_SUIT);
    b -= TEMPER_HURT * Math.min(1, Math.max(0, num(t.hurt, 0) / 1000));
    b -= TEMPER_WIND * (1 - Math.min(1, Math.max(0, num(t.wind, 1))));
    return Math.min(1, Math.max(0, b));
  }

  // How careful being hurt makes it (0..1): nothing below HURT_FLOOR (a
  // scratch: slice 1's feet exactly), rising to clone.fear_pm (knobs.fear,
  // 0..1; not told: 0) at 1000 hurt, × (1.4 − boldness) (1 at the default
  // 0.4; a bold clone is less moved), at most 1.
  const HURT_FLOOR = 150;
  const care = (h, knobs) => C().call("feet_fn", ["care", h, knobs], 2);
  // What care does to the feet (c: care's), through slice 1's own figures:
  // its ring CARE_MARGIN × c farther out; its give-ground band × (1 − c)
  // (it gives ground sooner); its dwell × (1 + CARE_DWELL × c) (it steps in
  // less often); past OPEN_CARE it steps in only when the player is open
  // (facing away from it: the view's `other.yaw`; down is the plain mind's);
  // its facing turned by up to HURT_TURN (reached at c = 0.5) to keep its
  // hurt side away (within Mind.FACING, so its blows still go); and it
  // circles toward the side with more open floor behind it (a corner's
  // least), switching only past OPEN_HYST.
  const CARE_MARGIN = 2, CARE_DWELL = 3, OPEN_CARE = 0.25, HURT_TURN = 0.3;
  const figures = (c) => ({ margin: CARE_MARGIN * c, band: 1 - c, dwell: 1 + CARE_DWELL * c, openOnly: c >= OPEN_CARE });

  // Disarmed (it holds nothing it can strike with: Bout.view's `armed`,
  // a plate or a bare hand is not; the gloves are) with a hand that
  // grasps, what it could take (`arsenal`): each floor item and rack place
  // the view marks a weapon, that a grasping hand of its can hold (a row
  // held only in two hands, `two`, needs both hands grasping and empty),
  // whose place to stand (`at`: the item itself, kept inside; at the rack,
  // RACK_KEEP off its wall in front of the place) is within its take's
  // reach (Rack.ITEM_REACH on the floor, Rack.REACH at the rack). The hand:
  // an empty grasping one, the right first, else a grasping one holding a
  // shield (given up for it).
  const stands = (view) => (view.rack || []).map((r) => (window.Rack.stand ? window.Rack.stand(r.place, RACK_KEEP) : null));
  const arsenal = (view, me) => C().call("feet_fn", ["arsenal", { items: view.items, rack: view.rack }, me, roomOf(), stands(view), window.Rack.ITEM_REACH, window.Rack.REACH], 4);
  // m past the player's reach (or the two radii) it keeps going for a
  // weapon or keeping away
  const DANGER_PAD = 0.3;
  // how hurt a disarmed clone with nothing to take must be to give up the
  // fight (below it, it fights on bare-handed as slice 1)
  const HELPLESS_HURT = 500;

  // ---- stage 3E, the third slice: fleeing, cowering, pleading ----
  //
  // Helpless (slice 2's rule), its `intent` stays "helpless" and its `mode`
  // says which of three it shows (the HUD's note; "helpless" itself is not
  // shown any more):
  //   "flee": standing and able to get away, it keeps to the walls away
  //     from the player (slice 2's refuge and way round); once the player
  //     is within its run distance (danger + clone.flee_mm, knobs.fleeRun
  //     metres) it dashes straight away from them (the T dash: `dash` true,
  //     at most one each DASH_GAP_MS, only with DASH_WIND wind and the dash's
  //     length clear of the walls), between dashes at its full walk. It
  //     turns its back to go only while the player is beyond BACK_PAD past
  //     its run distance; nearer it backs off facing them.
  //   "cower": cornered, unable to stand, or out of wind and caught, it
  //     stops, crouched, its arms over its head (Cower), flinching.
  //   "plead": stood over by a calm player facing it, it kneels (its
  //     crouch) facing them, its open hands raised (Cower).
  // No game rule: it can still be struck and killed as before.
  // The memory: f.help { mode, since, closing (m/s, the player's closing
  // speed, smoothed over CLOSE_TAU_MS), lastD, lastAt, dashAt, back, tired }.
  const RUN_PAD = 1; // m past the danger distance it runs (clone.flee_mm's default)
  const DASH_GAP_MS = 1500; // ms between its dashes (a dash is 0.2 s; it walks between)
  const DASH_WIND = 400; // of its wind (of 1000): two dashes' worth (180 each) and some, so a dash does not leave it gasping
  const TIRED_HYST = 100; // wind past DASH_WIND before it is fresh again
  const DASH_M = 2.5; // m a dash carries it (Move: 12.5 m/s for 0.2 s)
  const BACK_PAD = 1.5; // m past its run distance beyond which it turns its back to go
  const BACK_HYST = 0.3; // m either side of that before it turns again
  // cowering
  const CORNER_GAIN = 1; // m farther from the player a way along the walls must take it, or it is cornered
  const CORNER_HYST = 1; // m more gain before it leaves a corner
  const RUN_LEAVE = 0.5; // m past its run distance before it is no longer cornered
  const MODE_HOLD_MS = 600; // ms it keeps to fleeing or cowering before changing
  const FLINCH_FROM = 0.3, FLINCH_SPAN = 1.7; // m/s: the closing speed the flinch starts at, and how much faster is a full one
  const COWER_TURN = 0.35; // rad its shoulder is turned to the player
  // pleading
  const PLEAD_PAD = 0.5; // m past the player's reach within which it pleads
  const PLEAD_FACING = Math.cos(Math.PI / 4); // the player's facing within 45° of it
  const RUSH = 1; // m/s: closing this fast (or swinging) is a rush, not standing over it
  const PLEAD_AFTER_MS = 600; // ms those hold before it pleads
  const PLEAD_LEAVE_MS = 1000; // ms they fail (not by a rush) before it stops

  // (creatures 5, design 10.2) Whether a body of its kind fears (the
  // view's `self.kind`, Creature.mind's; not told: a man, who does).
  const fears = (me) => !(me && me.kind && me.kind.fears === false);

  // What the feet read of the view (the plain mind's too), handed to the core.
  const selfOf = (me) => me && { alive: me.alive, awake: me.awake, posture: me.posture, grasp: me.grasp, armed: me.armed, empty: me.empty, body: me.body, reach: me.reach, radius: me.radius, pos: me.pos, yaw: me.yaw, swinging: me.swinging, strikeEnd: me.strikeEnd, wind: me.wind, kind: me.kind && { fears: me.kind.fears }, hand: me.hand, style: me.style, capacity: me.capacity };
  const otherOf = (you) => you && { alive: you.alive, awake: you.awake, down: you.down, pos: you.pos, reach: you.reach, radius: you.radius, yaw: you.yaw, swinging: you.swinging, centre: you.centre, head: you.head, chest: you.chest, top: you.top };

  // feet_decide's arguments (slice 5r: also crossed with the clone's other layers)
  function args(f, m, view, knobs, now, rng) {
    const R = window.Rack, B = window.Blade, M = window.Mortal;
    const v = view && { fighting: view.fighting, self: selfOf(view.self), other: otherOf(view.other), items: view.items, rack: view.rack };
    const bladeOn = !!B && B.on(knobs);
    const bv = bladeOn && view && view.self && view.other ? B.viewOf(view) : null;
    const mm = { nextAt: m.nextAt, tookAt: m.tookAt, resting: m.resting };
    return [f, mm, v, knobs, now, typeof rng === "function", bv, bladeOn ? B.env() : null, roomOf(), view ? stands(view) : [], R ? R.ITEM_REACH : NaN, R ? R.REACH : NaN, M ? M.HEAD_MARGIN : NaN, bladeOn];
  }
  // feet_decide's answer kept: the decision
  function took(f, m, [nf, d, resting, tookAt]) {
    Object.assign(f, nf);
    m.resting = resting;
    m.tookAt = tookAt;
    return d;
  }
  function decide(f, m, view, knobs, now, rng) {
    if (!told(knobs)) return window.Mind.decide(m, view, knobs, now, rng);
    return took(f, m, C().feetDecide(args(f, m, view, knobs, now, rng), rng));
  }

  return { create, decide, args, took, told, fears, temper, TEMPER_SIZE, TEMPER_REACH, TEMPER_SUIT, TEMPER_HURT, TEMPER_WIND, WEAK_BOLD, PRESS_BOLD, DOWN_ARRIVE, PLEAD_PAD, PLEAD_FACING, RUSH, PLEAD_AFTER_MS, PLEAD_LEAVE_MS, CORNER_GAIN, CORNER_HYST, RUN_LEAVE, MODE_HOLD_MS, FLINCH_FROM, FLINCH_SPAN, COWER_TURN, RUN_PAD, DASH_GAP_MS, DASH_WIND, TIRED_HYST, DASH_M, BACK_PAD, BACK_HYST, strike, hold, dials, inside, keep, roomOf, hurt, care, figures, arsenal, HURT_FLOOR, HELPLESS_HURT, CARE_MARGIN, CARE_DWELL, OPEN_CARE, HURT_TURN, DANGER_PAD, STRIKE, MEASURE, DWELL_MS, TURN_MS, BACK_PREF, ARC, CIRCLE_PACE, FOLLOW_PACE, FAR, GIVE, IN_MS, STRIKE_SLACK, WALL_KEEP, RACK_KEEP };
})();
