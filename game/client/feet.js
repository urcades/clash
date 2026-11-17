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
  // m inside Clone.LIMIT its goals stay (it never steps into a wall)
  const WALL_KEEP = 0.5;
  // m off the rack's wall, and past the rack's ends, its goals stay
  const RACK_KEEP = 1.5, RACK_SIDE = 0.6;
  const WALL_Z = -12; // the rack's wall (Rack's WALL_Z)

  const create = () => ({ phase: "hold", until: null, side: 0, sideUntil: 0, inAt: 0 });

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

  // the rack's span along its wall (x), from Rack's places
  function rackSpan() {
    const xs = window.Rack.places().map((p) => p.pos[0]);
    return [Math.min(...xs) - RACK_SIDE, Math.max(...xs) + RACK_SIDE];
  }
  const room = () => window.Clone.LIMIT - WALL_KEEP;
  function inside(p) {
    const r = room();
    if (Math.abs(p[0]) > r || Math.abs(p[1]) > r) return false;
    const [x0, x1] = rackSpan();
    return !(p[0] >= x0 && p[0] <= x1 && p[1] < WALL_Z + RACK_KEEP);
  }
  // `p` brought inside: into the room, then off the rack
  function keep(p) {
    const r = room(), q = [Math.max(-r, Math.min(r, p[0])), Math.max(-r, Math.min(r, p[1]))];
    const [x0, x1] = rackSpan();
    if (q[0] >= x0 && q[0] <= x1 && q[1] < WALL_Z + RACK_KEEP) q[1] = WALL_Z + RACK_KEEP;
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

  function decide(f, m, view, knobs, now, rng) {
    const plain = window.Mind.decide(m, view, knobs, now, rng);
    if (!told(knobs)) return plain;
    const me = view && view.self, you = view && view.other;
    // (the plain mind's alone: passive, dead or out, a foe dead, out or
    // down, resting, taking up a weapon, or itself off its feet)
    if (!view || !view.fighting || !me || !you || !me.alive || !me.awake || !you.alive || !you.awake || you.down || plain.resting || plain.take !== null || (me.posture || 0) !== 0) {
      f.phase = "hold";
      f.until = null;
      return plain;
    }
    const d = dials(knobs), at = you.pos;
    const dx = me.pos[0] - at[0], dz = me.pos[2] - at[2], dist = Math.hypot(dx, dz);
    const u = dist > 1e-9 ? [dx / dist, dz / dist] : [Math.sin(me.yaw), Math.cos(me.yaw)];
    const strikeAt = strike(me.reach, me.radius + you.radius);
    const holdAt = hold(Number.isFinite(you.reach) && you.reach > 0 ? you.reach : me.reach, strikeAt, knobs);
    side(f, u, you, now, rng);
    // the phase: a swing running sends it out; out and recovered at its
    // ring, it holds for a dwell; the dwell and its pause over, it steps in
    if (me.swinging) f.phase = "out";
    if (f.phase === "out" && !me.swinging && dist >= holdAt - d.band - 1e-9) {
      f.phase = "hold";
      f.until = null;
    }
    if (f.phase === "hold" && f.until === null) f.until = now + d.dwell * (DWELL_MS[0] + (DWELL_MS[1] - DWELL_MS[0]) * rng());
    if (f.phase === "hold" && now >= f.until && now >= m.nextAt && !me.swinging) {
      f.phase = "in";
      f.inAt = now;
    }
    if (f.phase === "in" && now - f.inAt > IN_MS) f.phase = "out";
    let goal, pace = null, attack = null;
    if (f.phase === "in") {
      goal = keep([at[0] + u[0] * strikeAt, at[2] + u[1] * strikeAt]);
      if (dist <= strikeAt + STRIKE_SLACK) attack = plain.attack;
    } else if (f.phase === "out") {
      goal = ring(f, at, u, holdAt, 0);
    } else {
      goal = ring(f, at, u, holdAt, Math.abs(dist - holdAt) < RING ? ARC : 0);
      if (dist < holdAt - d.band) pace = null; // (giving ground: its full walk)
      else if (dist > holdAt + FAR) pace = null; // (far off: it closes)
      else pace = dist > holdAt + d.band ? FOLLOW_PACE : CIRCLE_PACE;
      if (dist <= strikeAt) attack = plain.attack; // (come inside its striking distance: struck)
    }
    return { ...plain, goal, attack, pace, intent: f.phase };
  }

  return { create, decide, strike, hold, dials, inside, keep, side, STRIKE, MEASURE, DWELL_MS, TURN_MS, BACK_PREF, ARC, CIRCLE_PACE, FOLLOW_PACE, FAR, GIVE, IN_MS, STRIKE_SLACK, WALL_KEEP, RACK_KEEP };
})();
