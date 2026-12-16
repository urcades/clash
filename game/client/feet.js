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
  // [x, z] turned by `a` radians (counter-clockwise seen from above, +y up)
  const rot = (u, a) => [u[0] * Math.cos(a) + u[1] * Math.sin(a), -u[0] * Math.sin(a) + u[1] * Math.cos(a)];

  // The circling side (1 or −1): toward the player's back BACK_PREF of the
  // time (the side whose step round brings the clone's bearing from them
  // furthest from where they face), else the other; by chance with no
  // facing known. Kept TURN_MS.
  function side(f, u, you, now, rng) {
    if (f.side !== 0 && now < f.sideUntil) return f.side;
    let s;
    if (Number.isFinite(you.yaw)) {
      const F = [-Math.sin(you.yaw), -Math.cos(you.yaw)];
      const ahead = (k) => { const b = rot(u, k * ARC); return b[0] * F[0] + b[1] * F[1]; };
      const back = ahead(1) <= ahead(-1) ? 1 : -1;
      s = rng() < BACK_PREF ? back : -back;
    } else s = rng() < 0.5 ? 1 : -1;
    f.side = s;
    f.sideUntil = now + TURN_MS[0] + (TURN_MS[1] - TURN_MS[0]) * rng();
    return s;
  }

  // The point `dist` from `at` round the ring by `arc` on the circling
  // side; past a wall or at the rack, further round, then the other way
  // (which becomes its side), else the nearest point inside.
  function ring(f, at, u, dist, arc) {
    for (const k of [0, 1, 2, 3]) for (const s of [f.side, -f.side]) {
      const b = rot(u, s * (arc + k * ARC_MORE)), p = [at[0] + b[0] * dist, at[2] + b[1] * dist];
      if (inside(p)) {
        if (s !== f.side) f.side = s;
        return p;
      }
    }
    return keep([at[0] + u[0] * dist, at[2] + u[1] * dist]);
  }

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
  const HURT_HAND = 200, HURT_EYE = 120, HURT_LEG = 250, HURT_LEG_BROKEN = 150, HURT_LEG_CRACKED = 60, HURT_TRUNK = 100;
  const HURT_BLEED = 120, HURT_BLEED_MOST = 300, HURT_LUNGS = 0.25;
  const BLEED_FULL = 12; // voxels: Blood's FULL_SIZE, a wound this big bleeds its fullest
  const BLEED_FADE_MS = 14000;
  const HURT_BLOOD = 1.6; // (slice 3) hurt per thousandth of blood lost // blood.fade_ms's default: a wound bleeds less as it ages
  const TRUNK = ["head", "neck", "torso", "hips"];
  // caps bits (Mortal's): the grasps, the legs, the eyes
  const GRASP_LEFT = 0, GRASP_RIGHT = 1, STAND_LEFT = 2, STAND_RIGHT = 3, EYE_LEFT = 6, EYE_RIGHT = 7;
  function hurt(body) {
    if (!body) return { hurt: 0, side: null };
    const caps = Number.isInteger(body.caps) ? body.caps : null;
    const has = (bit) => caps === null || (caps & (1 << bit)) !== 0;
    const names = Array.isArray(body.names) ? body.names : [];
    const gone = (id) => { const i = names.indexOf(id); return i >= 0 && Number.isInteger(body.parts) && (body.parts & (1 << i)) === 0; };
    let h = 0, left = 0, right = 0;
    if (!has(GRASP_LEFT)) { h += HURT_HAND; left++; }
    if (!has(GRASP_RIGHT)) { h += HURT_HAND; right++; }
    if (!has(EYE_LEFT)) { h += HURT_EYE; left++; }
    if (!has(EYE_RIGHT)) { h += HURT_EYE; right++; }
    for (const [bit, side] of [[STAND_LEFT, "left"], [STAND_RIGHT, "right"]]) {
      if (!has(bit)) { h += HURT_LEG; continue; }
      const legs = [names.indexOf(`${side}-leg`), names.indexOf(`${side}-foot`)].filter((i) => i >= 0);
      let worst = 0;
      for (const b of body.breaks || []) if (legs.includes(b.part)) worst = Math.max(worst, b.level | 0);
      h += worst >= 2 ? HURT_LEG_BROKEN : worst === 1 ? HURT_LEG_CRACKED : 0;
    }
    // (blood, slice 3) with its pain known, pain and blood lost are the
    // hurt, in place of the stand-ins below (the sides still from caps)
    if (Number.isFinite(body.pain)) {
      const lost = Number.isFinite(body.bloodPm) ? Math.max(0, 1000 - body.bloodPm) : 0;
      return { hurt: Math.min(1000, Math.round(Math.max(Math.min(1000, body.pain), lost * HURT_BLOOD))), side: left > right ? "left" : right > left ? "right" : null };
    }
    for (const id of TRUNK) if (gone(id)) h += HURT_TRUNK;
    let bleed = 0;
    for (const w of body.wounds || []) {
      const age = Number.isFinite(w.ageMs) ? Math.max(0, w.ageMs) : Infinity;
      bleed += HURT_BLEED * Math.min(1, Math.max(0, Number(w.size) || 0) / BLEED_FULL) * Math.exp(-age / BLEED_FADE_MS) * (w.severed ? 2 : 1);
    }
    h += Math.min(HURT_BLEED_MOST, bleed);
    if (Number.isFinite(body.lungsPm)) h += HURT_LUNGS * Math.max(0, 1000 - body.lungsPm);
    return { hurt: Math.min(1000, Math.round(h)), side: left > right ? "left" : right > left ? "right" : null };
  }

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
  function care(h, knobs) {
    const fear = Math.min(1, Math.max(0, Number(knobs.fear) || 0));
    if (!(fear > 0) || !(h > HURT_FLOOR)) return 0;
    const s = Math.min(1, (h - HURT_FLOOR) / (1000 - HURT_FLOOR));
    return Math.min(1, s * fear * (1.4 - dials(knobs).bold));
  }
  // What care does to the feet (c: care's), through slice 1's own figures:
  // its ring CARE_MARGIN × c farther out; its give-ground band × (1 − c)
  // (it gives ground sooner); its dwell × (1 + CARE_DWELL × c) (it steps in
  // less often); past OPEN_CARE it steps in only when the player is open
  // (facing away from it: the view's `other.yaw`; down is the plain mind's);
  // its facing turned by up to HURT_TURN (reached at c = 0.5) to keep its
  // hurt side away (within Mind.FACING, so its blows still go); and it
  // circles toward the side with more open floor behind it (a corner's
  // least), switching only past OPEN_HYST.
  const CARE_MARGIN = 2, CARE_DWELL = 3, OPEN_CARE = 0.25, HURT_TURN = 0.3, OPEN_HYST = 1;
  const figures = (c) => ({ margin: CARE_MARGIN * c, band: 1 - c, dwell: 1 + CARE_DWELL * c, openOnly: c >= OPEN_CARE });
  const openness = (p) => 2 * room() - Math.abs(p[0]) - Math.abs(p[1]);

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
  function arsenal(view, me) {
    const g = me.grasp || {}, empty = (h) => !(me.empty && me.empty[h] === false), R = window.Rack;
    const hand = (two) => {
      if (two) return g.left && g.right && empty("left") && empty("right") ? "right" : null;
      for (const h of ["right", "left"]) if (g[h] && empty(h)) return h;
      for (const h of ["right", "left"]) if (g[h]) return h;
      return null;
    };
    const out = [];
    for (const it of view.items || []) {
      const h = it.weapon ? hand(!!it.two) : null, at = keep([it.pos[0], it.pos[2]]);
      if (h && Math.hypot(at[0] - it.pos[0], at[1] - it.pos[2]) <= R.ITEM_REACH - TAKE_SLACK) out.push({ key: `floor:${it.id}`, from: "floor", id: it.id, item: it.id, pos: [it.pos[0], it.pos[2]], at, reach: R.ITEM_REACH, hand: h });
    }
    for (const r of view.rack || []) {
      const h = r.weapon ? hand(!!r.two) : null;
      if (h) out.push({ key: `rack:${r.place}`, from: "rack", id: r.place, item: r.item, pos: [r.pos[0], r.pos[2]], at: R.stand ? R.stand(r.place, RACK_KEEP) : [r.pos[0], wallZ() + RACK_KEEP], reach: R.REACH, hand: h });
    }
    return out;
  }
  // m inside its take's reach it stands, and the slack it allows itself
  const TAKE_SLACK = 0.1;
  // m past the player's reach (or the two radii) it keeps going for a
  // weapon or keeping away; its way round goes ROUND_PAD further out, its
  // next goal ROUND_STEP (rad) round the player
  const DANGER_PAD = 0.3, ROUND_PAD = 0.35, ROUND_STEP = 0.6;
  // × the danger distance within which it faces the player while going
  const FACE_NEAR = 2;
  // the choice's cost, in metres: per metre its straight way would pass
  // inside the danger distance; a weapon nearer the player than to itself;
  // one the player stands over; the one it already goes for (less)
  const PASS_W = 2, CLOSER_W = 3, BLOCKED_W = 20, KEEP_W = 1;
  // round the player's back: metres of cost for a way round in front
  const BACK_W = 1.5;
  // helpless: its refuge is a point along the walls (REFUGE_STEP apart, not
  // within CORNER of two walls), the farthest from the player its way
  // allows; another only when better by REFUGE_HYST
  const REFUGE_STEP = 1, CORNER = 2.5, REFUGE_HYST = 1.5;
  // how hurt a disarmed clone with nothing to take must be to give up the
  // fight (below it, it fights on bare-handed as slice 1)
  const HELPLESS_HURT = 500;

  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const len = (v) => Math.hypot(v[0], v[1]);
  // the least distance from `p` to the segment a → b
  function segDist(p, a, b) {
    const ab = sub(b, a), ap = sub(p, a), l2 = ab[0] * ab[0] + ab[1] * ab[1];
    const t = l2 > 1e-12 ? Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1]) / l2)) : 0;
    return len(sub(p, [a[0] + ab[0] * t, a[1] + ab[1] * t]));
  }
  const yawTo = (from, to) => Math.atan2(from[0] - to[0], from[1] - to[1]);
  const wrapA = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  const danger = (me, you) => Math.max(Number.isFinite(you.reach) && you.reach > 0 ? you.reach : 0, me.radius + you.radius) + DANGER_PAD;
  const forward = (you) => (Number.isFinite(you.yaw) ? [-Math.sin(you.yaw), -Math.cos(you.yaw)] : null);

  // The next goal on its way from M to T keeping outside D of the player
  // at P: T when the straight way is clear; else ROUND_STEP round the
  // player at D + ROUND_PAD, the way round past their back (F: their
  // facing) unless that goal is outside, kept (f.round) until clear.
  function route(f, M, T, P, D, F) {
    if (segDist(P, M, T) >= D) { f.round = 0; return keep(T); }
    const R = D + ROUND_PAD, a = Math.atan2(M[1] - P[1], M[0] - P[0]), d = wrapA(Math.atan2(T[1] - P[1], T[0] - P[0]) - a);
    const way = (s) => {
      const arc = s === Math.sign(d || 1) ? Math.abs(d) : 2 * Math.PI - Math.abs(d), mid = a + (s * arc) / 2;
      const g = a + s * Math.min(ROUND_STEP, arc), p = [P[0] + R * Math.cos(g), P[1] + R * Math.sin(g)];
      const front = F ? F[0] * Math.cos(mid) + F[1] * Math.sin(mid) : 0;
      return { s, p, cost: arc * R + BACK_W * (front + 1), inside: inside(p) };
    };
    const ways = [way(1), way(-1)].sort((x, y) => (x.inside !== y.inside ? (x.inside ? -1 : 1) : x.cost - y.cost));
    const kept = f.round ? ways.find((w) => w.s === f.round && w.inside) : null, w = kept || ways[0];
    f.round = w.s;
    return keep(w.p);
  }

  // Disarmed with something to take (kit: arsenal's): its decision, or
  // null when the player stands over the one it wants and is not occupied
  // (not down, not facing away from it): then it holds off (the caller).
  function rearm(f, m, plain, view, kit, now, strikeAt) {
    const me = view.self, you = view.other, M = [me.pos[0], me.pos[2]], P = [you.pos[0], you.pos[2]];
    const D = danger(me, you), F = forward(you), toMe = sub(M, P), dist = len(toMe);
    const occupied = !!you.down || (!!F && dist > 1e-9 && (F[0] * toMe[0] + F[1] * toMe[1]) / dist < 0);
    let best = null, bc = Infinity;
    for (const k of kit) {
      const mine = len(sub(k.at, M)), theirs = len(sub(k.at, P));
      const cost = mine + PASS_W * Math.max(0, D - segDist(P, M, k.at)) + (theirs < mine ? CLOSER_W : 0) + (theirs < D ? BLOCKED_W : 0) - (f.want === k.key ? KEEP_W : 0);
      if (cost < bc) { best = k; bc = cost; }
    }
    f.want = best.key;
    const blocked = len(sub(best.at, P)) < D;
    const face = dist <= FACE_NEAR * D ? yawTo(M, P) : null;
    const out = { ...plain, attack: null, take: null, crouch: false, pace: null, intent: "rearm", mode: "rearm" };
    if (len(sub(best.pos, M)) <= best.reach && !me.swinging && m.tookAt !== now) {
      m.tookAt = now;
      return { ...out, goal: M, face: face === null ? me.yaw : face, take: best.id, takeHand: best.hand, takeFrom: best.from, takeItem: best.item };
    }
    if (blocked && !occupied) return null;
    const goal = blocked ? keep(best.at) : route(f, M, best.at, P, D, F);
    // (cornered inside its bare-hand striking distance: it may punch or shove)
    const attack = dist <= strikeAt ? plain.attack : null;
    return { ...out, goal, face: face === null ? yawTo(M, goal) : face, attack };
  }

  // Helpless: as far from the player as the arena allows, along the walls
  // and out of the corners, facing them, never striking.
  function flee(f, plain, view) {
    const me = view.self, you = view.other, M = [me.pos[0], me.pos[2]], P = [you.pos[0], you.pos[2]], D = danger(me, you);
    const r = room(), score = (p) => len(sub(p, P)) - PASS_W * Math.max(0, D - segDist(P, M, p));
    let best = null, bs = -Infinity;
    for (let t = -r; t <= r + 1e-9; t += REFUGE_STEP) {
      for (const p of [[t, r], [t, -r], [r, t], [-r, t]]) {
        if (Math.abs(p[0]) > r - CORNER && Math.abs(p[1]) > r - CORNER) continue;
        if (!inside(p)) continue;
        const sc = score(p);
        if (sc > bs) { best = p; bs = sc; }
      }
    }
    if (!f.refuge || !inside(f.refuge) || score(f.refuge) < bs - REFUGE_HYST) f.refuge = best;
    const goal = route(f, M, f.refuge, P, D, forward(you));
    return { ...plain, goal, face: len(sub(M, P)) > 1e-9 ? yawTo(M, P) : me.yaw, attack: null, take: null, crouch: false, pace: null, intent: "helpless", mode: "helpless" };
  }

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
  const CLOSE_TAU_MS = 150; // ms over which the player's closing speed is smoothed

  function helpless(f, plain, view, knobs, now, rng) {
    const me = view.self, you = view.other, M = [me.pos[0], me.pos[2]], P = [you.pos[0], you.pos[2]], D = danger(me, you);
    const h = f.help || (f.help = { mode: null, since: now, closing: 0, lastD: null, lastAt: null, dashAt: -Infinity, back: false, tired: false });
    const dist = len(sub(M, P));
    // the player's closing speed (m/s, toward it +), smoothed
    if (h.lastAt !== null && now > h.lastAt) {
      const dt = now - h.lastAt, raw = ((h.lastD - dist) / dt) * 1000;
      h.closing += (raw - h.closing) * Math.min(1, dt / CLOSE_TAU_MS);
    }
    h.lastD = dist;
    h.lastAt = now;
    const runPad = knobs.fleeRun != null && Number.isFinite(Number(knobs.fleeRun)) ? Math.max(0, Number(knobs.fleeRun)) : RUN_PAD;
    const runAt = D + runPad;
    const wind = Number.isFinite(me.wind) ? me.wind : 1000;
    h.tired = h.tired ? wind < DASH_WIND + TIRED_HYST : wind < DASH_WIND;
    const standing = (me.posture || 0) === 0;
    // cornered: the player within its run distance (and RUN_LEAVE more to
    // leave it) and no wall point it can reach without passing them that
    // takes it CORNER_GAIN farther off (CORNER_GAIN + CORNER_HYST to leave)
    const gain = standing ? wallGain(M, P, D, dist) : -Infinity;
    h.cornered = h.cornered ? dist < runAt + RUN_LEAVE && gain < CORNER_GAIN + CORNER_HYST : dist < runAt && gain < CORNER_GAIN;
    // caught: out of wind (tired) with the player within its run distance
    const caught = h.tired && dist < runAt;
    let mode = !standing || h.cornered || caught ? "cower" : "flee";
    // (between fleeing and cowering only after MODE_HOLD_MS in the one it
    // shows; off its feet, at once)
    if (standing && (h.mode === "flee" || h.mode === "cower") && mode !== h.mode && now - h.since < MODE_HOLD_MS) mode = h.mode;
    // pleading: the player within PLEAD_PAD of their reach, facing it
    // (within PLEAD_FACING), not down, not rushing (closing slower than
    // RUSH) and not swinging, all for PLEAD_AFTER_MS; it leaves on a rush
    // or a swing at once (for cowering), else once those have failed for
    // PLEAD_LEAVE_MS (for fleeing or cowering, as above)
    const reachOf = Number.isFinite(you.reach) && you.reach > 0 ? you.reach : me.radius + you.radius;
    const F = forward(you), facing = !!F && dist > 1e-9 && (F[0] * (M[0] - P[0]) + F[1] * (M[1] - P[1])) / dist >= PLEAD_FACING;
    const rushing = h.closing >= RUSH || !!you.swinging;
    const ok = dist <= reachOf + PLEAD_PAD && facing && !rushing && !you.down;
    if (ok) { if (h.okSince == null) h.okSince = now; h.badSince = null; } else { h.okSince = null; if (h.badSince == null) h.badSince = now; }
    if (h.mode === "plead") {
      if (rushing) mode = "cower";
      else if (ok || now - h.badSince < PLEAD_LEAVE_MS) mode = "plead";
    } else if (ok && now - h.okSince >= PLEAD_AFTER_MS) mode = "plead";
    if (mode !== h.mode) { h.mode = mode; h.since = now; }
    if (mode === "plead") {
      // it kneels as low as it can (standing: the crouch; off its feet,
      // where it is), faces the player and raises its open hands (Cower)
      const at = dist > 1e-9 ? yawTo(M, P) : me.yaw;
      return { ...plain, goal: standing ? keep(M) : M, face: at, attack: null, take: null, crouch: standing, pace: 0, dash: false, flinch: 0, intent: "helpless", mode };
    }
    if (h.side === undefined) h.side = rng() < 0.5 ? 1 : -1;
    if (mode === "cower") {
      // it stops where it is, crouched (standing), its shoulder turned a
      // little to the player, flinching as they come on: by how fast they
      // close past FLINCH_FROM (fully FLINCH_SPAN faster), within its run
      // distance; their swing starting, fully
      const near = dist < runAt;
      const flinch = !near ? 0 : you.swinging ? 1 : Math.max(0, Math.min(1, (h.closing - FLINCH_FROM) / FLINCH_SPAN));
      const at = dist > 1e-9 ? wrapA(yawTo(M, P) + h.side * COWER_TURN) : me.yaw;
      return { ...plain, goal: standing ? keep(M) : M, face: at, attack: null, take: null, crouch: standing, pace: 0, dash: false, flinch, intent: "helpless", mode };
    }
    const out = flee(f, plain, view);
    // its facing: its back turned only while the player is well off
    h.back = h.back ? dist > runAt + BACK_PAD - BACK_HYST : dist > runAt + BACK_PAD + BACK_HYST;
    const face = h.back && len(sub(out.goal, M)) > GOAL_FACE ? yawTo(M, out.goal) : out.face;
    // the dash: the player within its run distance, its wind enough, the
    // last one DASH_GAP_MS ago, and its length straight away clear
    let dash = false;
    if (dist < runAt && !h.tired && now - h.dashAt >= DASH_GAP_MS && dist > 1e-9) {
      const u = [(M[0] - P[0]) / dist, (M[1] - P[1]) / dist];
      if (inside([M[0] + u[0] * DASH_M, M[1] + u[1] * DASH_M])) { dash = true; h.dashAt = now; }
    }
    return { ...out, face, dash, mode };
  }
  const GOAL_FACE = 0.3; // m: a goal nearer than this gives no way to face
  // cowering (see `helpless`)
  const CORNER_GAIN = 1; // m farther from the player a way along the walls must take it, or it is cornered
  const CORNER_HYST = 1; // m more gain before it leaves a corner
  const RUN_LEAVE = 0.5; // m past its run distance before it is no longer cornered
  const MODE_HOLD_MS = 600; // ms it keeps to fleeing or cowering before changing
  const FLINCH_FROM = 0.3, FLINCH_SPAN = 1.7; // m/s: the closing speed the flinch starts at, and how much faster is a full one
  const COWER_TURN = 0.35; // rad its shoulder is turned to the player
  // pleading (see `helpless`)
  const PLEAD_PAD = 0.5; // m past the player's reach within which it pleads
  const PLEAD_FACING = Math.cos(Math.PI / 4); // the player's facing within 45° of it
  const RUSH = 1; // m/s: closing this fast (or swinging) is a rush, not standing over it
  const PLEAD_AFTER_MS = 600; // ms those hold before it pleads
  const PLEAD_LEAVE_MS = 1000; // ms they fail (not by a rush) before it stops
  // The most a wall point (REFUGE_STEP apart, inside, its straight way from
  // M not within D of the player at P) takes it farther from the player.
  function wallGain(M, P, D, dist) {
    const r = room();
    let best = -Infinity;
    for (let t = -r; t <= r + 1e-9; t += REFUGE_STEP) {
      for (const p of [[t, r], [t, -r], [r, t], [-r, t]]) {
        if (!inside(p) || segDist(P, M, p) < D) continue;
        best = Math.max(best, len(sub(p, P)) - dist);
      }
    }
    return best;
  }

  // (creatures 5, design 10.2) Whether a body of its kind fears (the
  // view's `self.kind`, Creature.mind's; not told: a man, who does). A
  // kind that does not (the undead, the skeleton, the automaton) is never
  // careful for being hurt and never helpless: disarmed with nothing to
  // take, or with no hand that grasps, it comes on regardless; off its
  // feet it is the plain mind's (a crawl to the player, the ground blow).
  const fears = (me) => !(me && me.kind && me.kind.fears === false);
  function decide(f, m, view, knobs, now, rng) {
    const plain = window.Mind.decide(m, view, knobs, now, rng);
    if (!told(knobs)) return plain;
    const me = view && view.self, you = view && view.other;
    if (!fears(me)) knobs = { ...knobs, fear: 0 };
    // (stage 3E-3: off its feet, awake and helpless by slice 2's rule, a
    // foe awake: it cowers or pleads where it is)
    if (fears(me) && view && view.fighting && me && you && me.alive && me.awake && you.alive && you.awake && (me.posture || 0) !== 0) {
      const g = !!(me.grasp && (me.grasp.left || me.grasp.right));
      if (!g || (!me.armed && arsenal(view, me).length === 0 && hurt(me.body).hurt >= HELPLESS_HURT)) {
        f.phase = "hold";
        f.until = null;
        return helpless(f, plain, view, knobs, now, rng);
      }
    }
    // (the plain mind's alone: passive, dead or out, a foe dead or out,
    // resting, taking up a weapon, or itself off its feet)
    if (!view || !view.fighting || !me || !you || !me.alive || !me.awake || !you.alive || !you.awake || plain.resting || (me.posture || 0) !== 0) {
      f.help = null;
      f.phase = "hold";
      f.until = null;
      return plain;
    }
    const grasps = !!(me.grasp && (me.grasp.left || me.grasp.right));
    const kit = me.armed || !grasps ? [] : arsenal(view, me);
    // (the plain mind's take, of a weapon its hands can hold: as it is;
    // of one they cannot, a two-handed row with one grasping hand: dropped)
    if (plain.take !== null) {
      if (kit.some((k) => k.from === "floor" && k.id === plain.take)) {
        f.phase = "hold";
        f.until = null;
        return plain;
      }
      plain.take = null;
      delete plain.takeHand;
    }
    const body = hurt(me.body), c = care(body.hurt, knobs);
    const strikeAt = strike(me.reach, me.radius + you.radius);
    // helpless: no hand grasps, or disarmed with nothing to take and too hurt
    // (creatures 5: never, for a kind that does not fear)
    if (fears(me) && (!grasps || (!me.armed && kit.length === 0 && body.hurt >= HELPLESS_HURT))) {
      f.phase = "hold";
      f.until = null;
      return helpless(f, plain, view, knobs, now, rng);
    }
    f.help = null;
    let waiting = false;
    if (kit.length) {
      const r = rearm(f, m, plain, view, kit, now, strikeAt);
      if (r) {
        f.phase = "hold";
        f.until = null;
        return r;
      }
      waiting = true; // (the player stands over it: it holds off, never stepping in)
    } else f.want = null;
    f.refuge = null;
    // (a downed foe: the plain mind's; the blade on, struck from the side, 3E-2)
    const blade = window.Blade && window.Blade.on(knobs);
    if (you.down) {
      f.phase = "hold";
      f.until = null;
      if (blade) return downed(f, m, plain, view, knobs, now, rng, strikeAt);
      return plain;
    }
    // (stage 3E-2, taking its chances: each weakening it sees adds
    // WEAK_BOLD to its boldness, for its feet; with enough it presses)
    const weak = blade ? window.Blade.weakness(window.Blade.seen(view)) : 0;
    const boldNow = blade ? Math.min(1, dials(knobs).bold + WEAK_BOLD * weak) : 0;
    const d = blade ? dials({ ...knobs, bold: boldNow }) : dials(knobs), at = you.pos, k = figures(c);
    // (solid bodies, slice 5: and you near a drop behind it, knobs.press
    // (Brink's): it stays in for the next blow, as at a weakened player)
    const presses = blade && ((weak > 0 && boldNow >= PRESS_BOLD) || !!knobs.press);
    const dx = me.pos[0] - at[0], dz = me.pos[2] - at[2], dist = Math.hypot(dx, dz);
    const u = dist > 1e-9 ? [dx / dist, dz / dist] : [Math.sin(me.yaw), Math.cos(me.yaw)];
    // (waiting on a weapon the player stands over: outside their danger distance)
    const holdAt = Math.max(hold(Number.isFinite(you.reach) && you.reach > 0 ? you.reach : me.reach, strikeAt, knobs) + k.margin, waiting ? danger(me, you) : 0);
    const band = d.band * k.band;
    side(f, u, you, now, rng);
    // (hurt: toward the side with more open floor behind it)
    if (c > 0) {
      const s0 = f.side, pa = ring(f, at, u, holdAt, ARC), sa = f.side;
      f.side = -s0;
      const pb = ring(f, at, u, holdAt, ARC), sb = f.side;
      f.side = openness(pb) > openness(pa) + OPEN_HYST ? sb : sa;
    }
    // the phase: a swing running sends it out; out and recovered at its
    // ring, it holds for a dwell; the dwell and its pause over, it steps in
    // (hurt past OPEN_CARE, only while the player faces away; waiting on
    // a weapon, never)
    const F = forward(you), open = !!F && (F[0] * u[0] + F[1] * u[1]) < 0;
    // (its own blow still to land, `self.strikeEnd`: it stays planted where
    // it struck from, facing as it struck, and steps out only once the blow
    // is over; stepping back in its windup carried the blade off the body)
    const landing = me.swinging && Number.isFinite(me.strikeEnd) && now < me.strikeEnd;
    // (clone fix 3: a blow's facing is kept as its turn off the line to the
    // player it perceives, `rel`, so it follows a player who moves, through
    // the windup too, as the player's own body turns through its swing)
    const line = dist > 1e-9 ? Math.atan2(dx, dz) : me.yaw;
    const live = (b) => (b && Number.isFinite(b.rel) ? wrapA(line + b.rel) : b ? b.face : null);
    const aim = (b) => { if (b && !Number.isFinite(b.rel)) b.rel = wrapA(b.face - line); return b; };
    if (me.swinging && !f.struck && f.aimed) f.struck = { rel: f.aimed.rel, stand: Number.isFinite(f.aimed.stand) ? f.aimed.stand : Math.max(Math.min(dist, strikeAt), me.radius + you.radius) };
    else if (me.swinging && !f.struck) f.struck = { rel: null, stand: Math.max(Math.min(dist, strikeAt), me.radius + you.radius) };
    if (!me.swinging) f.struck = null;
    if (me.swinging) f.aimed = null;
    if (me.swinging) {
      f.blow = null; // (one plan a blow: the next step-in chooses again)
      // (pressing a weakened player, it stays in for the next blow)
      f.phase = presses || landing ? "in" : "out";
      if ((presses || landing) && f.inAt < now - 1) f.inAt = now;
    }
    if (f.phase === "out" && !me.swinging && dist >= holdAt - band - 1e-9) {
      f.phase = "hold";
      f.until = null;
    }
    if (f.phase === "hold" && f.until === null) f.until = now + d.dwell * k.dwell * (DWELL_MS[0] + (DWELL_MS[1] - DWELL_MS[0]) * rng());
    // (a back turned to it, seen moving off or not: no dwell, it goes in at
    // once, its pause still kept: clone fix 2)
    if (f.phase === "hold" && blade && open && f.until !== null && f.until > now) f.until = now;
    if (f.phase === "hold" && now >= f.until && now >= m.nextAt && !me.swinging && !waiting && (!k.openOnly || open)) {
      f.phase = "in";
      f.inAt = now;
      f.blow = null;
    }
    if (f.phase === "in" && now - f.inAt > IN_MS) f.phase = "out";
    // (stage 3E-2: the blade chooses where and how once a step-in is
    // decided, not every frame; nothing it holds reaches: no step-in)
    if (blade && f.phase === "in" && !me.swinging && !f.blow) {
      f.blow = aim(window.Blade.plan(view, knobs, rng, strikeAt));
      if (!f.blow) { f.phase = "hold"; f.until = null; }
    }
    let goal, pace = null, attack = null, crouch = plain.crouch, say = null;
    if (landing && !presses && f.struck) {
      // (kept at the distance it struck from: a player still, planted; one
      // walking off, followed until the blow is over)
      const st = f.struck.stand;
      goal = keep([at[0] + u[0] * st, at[2] + u[1] * st]);
    } else if (f.phase === "in" && blade && f.blow) {
      const b = f.blow;
      // (its goal a little inside the stand, so it walks onto it rather than
      // easing to a stop short of it behind a player who moves)
      const to = Math.max(me.radius + you.radius, b.stand - STRIKE_SLACK);
      goal = keep([at[0] + u[0] * to, at[2] + u[1] * to]);
      crouch = !!b.crouch;
      say = b.say;
      // (the blade's stand is already the farthest that reaches: a short
      // weapon has little slack past it, STAND_SLACK of its reach at most)
      if (dist <= b.stand + Math.min(STRIKE_SLACK, STAND_SLACK * me.reach) && now >= m.nextAt && !me.swinging && Math.abs(wrapA(live(b) - me.yaw)) <= window.Mind.FACING) { attack = bladeAttack(b, me); f.aimed = b; }
    } else if (f.phase === "in") {
      goal = keep([at[0] + u[0] * strikeAt, at[2] + u[1] * strikeAt]);
      if (dist <= strikeAt + STRIKE_SLACK) attack = plain.attack;
    } else if (f.phase === "out") {
      goal = ring(f, at, u, holdAt, 0);
    } else {
      goal = ring(f, at, u, holdAt, Math.abs(dist - holdAt) < RING ? ARC : 0);
      if (dist < holdAt - band) pace = null; // (giving ground: its full walk)
      else if (dist > holdAt + FAR) pace = null; // (far off: it closes)
      else pace = dist > holdAt + band ? FOLLOW_PACE : CIRCLE_PACE;
      if (dist <= strikeAt) attack = plain.attack; // (come inside its striking distance: struck)
      // (the blade on: struck with a blow it chose then, or none that reaches)
      if (attack && blade) {
        // (chosen once, then kept REPLAN_MS: never a choice every frame)
        if (!f.near || now - f.near.at > REPLAN_MS) f.near = { at: now, b: aim(window.Blade.plan(view, knobs, rng, Math.max(dist, me.radius + you.radius))) };
        const b = f.near.b;
        attack = b && Math.abs(wrapA(live(b) - me.yaw)) <= window.Mind.FACING ? bladeAttack(b, me) : null;
        if (attack) f.aimed = { rel: b.rel, stand: Math.max(dist, me.radius + you.radius) };
        if (b) say = b.say;
      }
    }
    // (hurt: its hurt side turned away, but not while it steps in to strike)
    let face = plain.face;
    if (f.phase === "in" && blade && f.blow) face = live(f.blow);
    if (landing && f.struck && Number.isFinite(f.struck.rel)) face = wrapA(line + f.struck.rel);
    if (c > 0 && body.side && f.phase !== "in" && Number.isFinite(face)) face = wrapA(face + (body.side === "left" ? 1 : -1) * HURT_TURN * Math.min(1, 2 * c));
    const mode = waiting ? "rearm" : c > 0 ? "evade" : "fight";
    const out = { ...plain, goal, face, attack, pace, intent: waiting ? "rearm" : c > 0 && f.phase !== "in" ? "evade" : f.phase, mode };
    if (blade) { out.crouch = crouch; out.say = say; out.weak = weak; }
    return out;
  }

  // Stage 3E-2: the order for a blow the blade chose (Blade.plan's `b`):
  // the plain order's keys and the movement its variant comes from
  // (`move`), its target for the HUD.
  const bladeAttack = (b, me) => ({ kind: b.kind, holdMs: b.holdMs, height: b.height, hand: me.hand === "left" ? "left" : "right", move: b.move, target: b.target });

  // Stage 3E-2, a downed player (design 6.4): it walks to the side of the
  // lying body and strikes down into it, by the blade's order (Blade.downed);
  // nothing it holds reaches a lying body: it stands off at its holding
  // distance, never swinging at air. Its pause and its rest are the plain
  // mind's (a rest is returned before this).
  function downed(f, m, plain, view, knobs, now, rng, strikeAt) {
    const me = view.self, you = view.other;
    // (its blow running: it stays where it struck from, facing it, till the
    // blow is over, never walking out of its own swing; the next blow is
    // chosen after)
    if (me.swinging) {
      f.downSwung = true;
      if (f.blow && f.blow.goal) return { ...plain, goal: keep(f.blow.goal), face: f.blow.face, attack: null, crouch: plain.crouch, pace: null, intent: "in", mode: "fight", say: f.blow.say, weak: 0 };
      return { ...plain, goal: keep([me.pos[0], me.pos[2]]), attack: null, pace: null, intent: "hold", mode: "fight", weak: 0 };
    }
    if (f.downSwung) { f.downSwung = false; f.blow = null; }
    if (!f.blow || !f.blow.goal) f.blow = window.Blade.downed(view, knobs, rng, strikeAt);
    const b = f.blow;
    if (!b) {
      // (nothing it holds reaches a lying body, crouched or not: no blow the
      // game has comes that low with this weapon, for the player either. It
      // waits over them at its striking distance, clear of the head, to
      // strike as they rise, not off at its holding distance. (The bodies,
      // slice 2: a lying body may now swing the light ground blow; this
      // wait does not yet keep out of its reach: a call, left for later)
      const at = you.centre || you.pos, dx = me.pos[0] - at[0], dz = me.pos[2] - at[2], dd = Math.hypot(dx, dz) || 1, u = [dx / dd, dz / dd];
      let off = Math.max(strikeAt, me.radius + you.radius);
      if (Array.isArray(you.head)) off = Math.max(off, window.Mind.headClearOff(at, u, you.head, me.radius + window.Mortal.HEAD_MARGIN + window.Mind.HEAD_SLACK));
      return { ...plain, goal: keep([at[0] + u[0] * off, at[2] + u[1] * off]), attack: null, crouch: false, pace: null, intent: "hold", mode: "fight", say: "over you: nothing reaches you down there", weak: 0 };
    }
    const dist = Math.hypot(me.pos[0] - b.goal[0], me.pos[2] - b.goal[1]);
    let attack = null;
    if (dist <= DOWN_ARRIVE && now >= m.nextAt && !me.swinging && Math.abs(wrapA(b.face - me.yaw)) <= window.Mind.FACING) attack = bladeAttack(b, me);
    return { ...plain, goal: keep(b.goal), face: b.face, attack, crouch: plain.crouch, pace: null, intent: "in", mode: "fight", say: b.say, weak: 0 };
  }

  return { create, decide, fears, temper, TEMPER_SIZE, TEMPER_REACH, TEMPER_SUIT, TEMPER_HURT, TEMPER_WIND, WEAK_BOLD, PRESS_BOLD, DOWN_ARRIVE, PLEAD_PAD, PLEAD_FACING, RUSH, PLEAD_AFTER_MS, PLEAD_LEAVE_MS, CORNER_GAIN, CORNER_HYST, RUN_LEAVE, MODE_HOLD_MS, FLINCH_FROM, FLINCH_SPAN, COWER_TURN, RUN_PAD, DASH_GAP_MS, DASH_WIND, TIRED_HYST, DASH_M, BACK_PAD, BACK_HYST, strike, hold, dials, inside, keep, roomOf, side, hurt, care, figures, arsenal, danger, segDist, HURT_FLOOR, HELPLESS_HURT, CARE_MARGIN, CARE_DWELL, OPEN_CARE, HURT_TURN, DANGER_PAD, STRIKE, MEASURE, DWELL_MS, TURN_MS, BACK_PREF, ARC, CIRCLE_PACE, FOLLOW_PACE, FAR, GIVE, IN_MS, STRIKE_SLACK, WALL_KEEP, RACK_KEEP };
})();
