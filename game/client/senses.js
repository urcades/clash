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

  const create = () => ({ shots: [], seen: null, vel: [0, 0], heard: null, struck: null, err: 0, velErr: 0, errUntil: -Infinity, belief: null, lostAt: null, lostYaw: 0 });
  function reset(s) {
    Object.assign(s, create());
    return s;
  }
  const on = (knobs) => !!knobs && Number(knobs.senses) > 0 && Number(knobs.mind) > 0 && Number.isFinite(Number(knobs.skill)) && Number.isFinite(Number(knobs.bold));
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const lerp3 = (a, skill) => (skill <= 5 ? a[0] + (a[1] - a[0]) * skill / 5 : a[1] + (a[2] - a[1]) * (skill - 5) / 5);

  // The dial's figures (design 5): reaction (× clone.react_pm, never under
  // the floor), aim, the range error (3 × aim, plan call 7), hearing (its
  // reach × 0.8 at skill 0, 1.2 at 10, × clone.hear_pm) and how far off a
  // noise is placed (share of its distance).
  function figures(knobs) {
    const skill = Math.min(10, Math.max(0, num(knobs && knobs.skill, 5)));
    const sf = 1.2 - 0.04 * skill;
    const aimM = lerp3(AIM, skill);
    return {
      reactMs: Math.max(REACT_FLOOR, lerp3(REACT, skill) * Math.max(0, num(knobs && knobs.react, 1))),
      aimM, rangeErr: RANGE_ERR * aimM, lead: lerp3(LEAD, skill) * Math.max(0, num(knobs && knobs.lead, 1)), velErr: lerp3(VEL_ERR, skill), hear: (2 - sf) * Math.max(0, num(knobs && knobs.hear, 1)), place: PLACE * sf,
    };
  }

  // rad seen to each side of its front, by which eyes see (`eyes`: Sight.blind's 0..1 each)
  function field(eyes, knobs) {
    if (!eyes) return NONE;
    const out = num(knobs && knobs.eyeOut, EYE_OUT), inn = num(knobs && knobs.eyeIn, EYE_IN);
    const l = eyes.left < SEES, r = eyes.right < SEES;
    return { left: Math.max(l ? out : 0, r ? inn : 0), right: Math.max(r ? out : 0, l ? inn : 0) };
  }
  // rad off its front (forward [−sin yaw, −cos yaw]), to its left positive
  function bearing(self, p) {
    const vx = p[0] - self.pos[0], vz = p[2] - self.pos[2];
    const s = Math.sin(self.yaw), c = Math.cos(self.yaw);
    return Math.atan2(-c * vx + s * vz, -s * vx - c * vz);
  }
  const inField = (fl, b) => (b >= 0 ? fl.left > 0 && b <= fl.left : fl.right > 0 && -b <= fl.right);
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

  const copy = (o) => ({ ...o, pos: o.pos.slice(), centre: o.centre ? o.centre.slice() : null, head: o.head ? o.head.slice() : null });
  // `o` moved by (dx, dz) on the floor: what it remembers, carried on
  function moved(o, dx, dz) {
    const sh = (p) => (p ? [p[0] + dx, p[1], p[2] + dz] : null);
    const joints = o.joints ? Object.fromEntries(Object.entries(o.joints).map(([k, p]) => [k, sh(p)])) : o.joints;
    return { ...o, pos: sh(o.pos), centre: sh(o.centre), head: sh(o.head), ...(o.joints !== undefined ? { joints } : {}), swinging: false, swing: null };
  }
  // a body it has only heard: standing there, whole as far as it knows
  function ghost(self, p, last) {
    if (last) return moved(last, p[0] - last.pos[0], p[2] - last.pos[2]);
    const y = self.pos[1];
    return { pos: [p[0], y, p[2]], radius: self.radius, alive: true, awake: true, down: false, chest: y + AIM_CHEST, top: y + 1.8, centre: null, head: null, reach: null, yaw: null, swinging: false };
  }

  // A new clone knows where the player is, as if it walked in facing them.
  function prime(s, other, now) {
    reset(s);
    if (other) s.shots.push({ t: now, delay: 0, span: REACT[0] + FRESH_MS, other: copy(other) });
    return s;
  }

  // A noise ({ kind, pos, reach (m), t (ms), by (its maker's body; 0
  // none) }) reaching `self` ({ id, pos }): kept, placed roughly, when it
  // carries to it; noticed a reaction time on.
  function hear(s, noise, self, knobs, rng) {
    if (!on(knobs) || !noise || !noise.pos || !self || noise.by === self.id) return false;
    const f = figures(knobs), dx = noise.pos[0] - self.pos[0], dz = noise.pos[2] - self.pos[2], d = Math.hypot(dx, dz);
    if (!(d <= (noise.reach || 0) * f.hear)) return false;
    const a = 2 * Math.PI * rng(), r = f.place * d * Math.sqrt(rng());
    s.heard = { pos: [noise.pos[0] + r * Math.cos(a), noise.pos[1], noise.pos[2] + r * Math.sin(a)], kind: noise.kind, t: noise.t, noticeAt: noise.t + f.reactMs };
    return true;
  }
  // A blow landed on it at `at` (world): felt at once, on that side.
  function struck(s, at, self, now) {
    if (!at || !self) return;
    const dx = at[0] - self.pos[0], dz = at[2] - self.pos[2], d = Math.hypot(dx, dz);
    const u = d > 1e-6 ? [dx / d, dz / d] : [-Math.sin(self.yaw), -Math.cos(self.yaw)];
    const p = [self.pos[0] + u[0] * TOUCH_M, self.pos[1], self.pos[2] + u[1] * TOUCH_M];
    s.struck = { pos: p, t: now };
    s.heard = { pos: p, kind: "blow", t: now, noticeAt: now };
  }

  function perceive(s, view, eyes, knobs, now, rng, look) {
    if (!on(knobs) || !view || !view.self || !view.other) {
      s.belief = null;
      return view;
    }
    const f = figures(knobs), me = view.self, you = view.other;
    const fl = me.alive !== false && me.awake !== false ? field(eyes, knobs) : NONE;
    const blind = !(fl.left > 0 || fl.right > 0);
    const oneEye = !blind && (eyes.left < SEES) !== (eyes.right < SEES);
    // (this frame's sight: only the gate reads the truth, and only when it passes)
    const b = bearing(me, you.centre || you.pos);
    const share = Number.isFinite(look) ? look : 1, dim = share < DIM;
    if (!blind && inField(fl, b) && share >= num(knobs.seenAt, SEEN_AT)) {
      const late = (oneEye && (b >= 0) === !(eyes.left < SEES)) || dim; // (on the lost eye's side, or barely seen)
      const delay = f.reactMs * (late ? ONE_EYE_LATE : 1);
      s.shots.push({ t: now, delay, span: delay + FRESH_MS, other: copy(you), dim });
    }
    const sh = s.shots, keepFrom = now - f.reactMs * ONE_EYE_LATE - VEL_MS - FRESH_MS;
    let drop = 0;
    while (sh.length - drop > 2 && sh[drop + 1].t < keepFrom) drop++;
    if (sh.length - drop > MAX_SHOTS) drop = sh.length - MAX_SHOTS;
    if (drop) sh.splice(0, drop);
    // the newest copy old enough to have reached it
    let i = sh.length - 1;
    while (i >= 0 && sh[i].t + sh[i].delay > now) i--;
    if (i >= 0 && sh[i] !== s.seen) {
      const c = sh[i];
      let j = i - 1;
      while (j > 0 && sh[j].t > c.t - VEL_MS) j--;
      if (j >= 0 && c.t - sh[j].t > 1) {
        const dt = (c.t - sh[j].t) / 1000, p = sh[j].other.pos;
        let vx = (c.other.pos[0] - p[0]) / dt, vz = (c.other.pos[2] - p[2]) / dt;
        const v = Math.hypot(vx, vz);
        if (v > MAX_SPEED) { vx *= MAX_SPEED / v; vz *= MAX_SPEED / v; }
        s.vel = [vx, vz];
      } else s.vel = [0, 0];
      s.seen = c;
    }
    // its error on how far they are, drawn anew now and then
    if (now >= s.errUntil) {
      s.err = (2 * rng() - 1) * f.rangeErr;
      s.velErr = (2 * rng() - 1) * f.velErr;
      s.errUntil = now + ERR_MS[0] + (ERR_MS[1] - ERR_MS[0]) * rng();
    }
    const seen = s.seen, fresh = !!seen && now - seen.t <= seen.span;
    const heard = s.heard && now >= s.heard.noticeAt ? s.heard : null;
    const seenT = seen ? seen.t : -Infinity, heardNew = !!heard && heard.t > seenT;
    const since = Math.max(seenT, heardNew ? heard.t : -Infinity);
    let kind, other;
    if (fresh && !blind) {
      kind = "sees";
      other = seen.other;
    } else if (blind) {
      kind = "blind";
      other = heard ? ghost(me, heard.pos, seen && seen.other) : seen ? seen.other : null;
    } else if (!(now - since <= num(knobs.memoryMs, MEMORY_MS))) {
      kind = "lost";
      other = heard && heardNew ? ghost(me, heard.pos, seen && seen.other) : seen ? seen.other : null;
    } else if (heardNew) {
      kind = "heard";
      other = ghost(me, heard.pos, seen && seen.other);
    } else {
      kind = "memory";
      const g = Math.min(now - seen.t, GUESS_MS) / 1000;
      const lim = window.Clone ? window.Clone.LIMIT : Infinity, limZ = lim + (window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0); // (the gun range: a long place)
      const gx = Math.max(-lim, Math.min(lim, seen.other.pos[0] + s.vel[0] * g)), gz = Math.max(-limZ, Math.min(limZ, seen.other.pos[2] + s.vel[1] * g));
      other = moved(seen.other, gx - seen.other.pos[0], gz - seen.other.pos[2]);
    }
    // (seeing them move: where they will be when its blow lands)
    const speed = Math.hypot(s.vel[0], s.vel[1]);
    if (kind === "sees" && f.lead > 0 && speed >= LEAD_FROM) {
      const t = f.lead * (1 + (s.velErr || 0)) * (now - seen.t + STRIKE_MS) / 1000;
      const lim = window.Clone ? window.Clone.LIMIT : Infinity, p = other.pos;
      // (in range and in bearing from itself, not along a straight line: a
      // player going round it stays round it, clone fix 3)
      const rx = p[0] - me.pos[0], rz = p[2] - me.pos[2], r = Math.hypot(rx, rz);
      let gx = p[0] + s.vel[0] * t, gz = p[2] + s.vel[1] * t;
      if (r > 1e-6) {
        const ux = rx / r, uz = rz / r, vr = s.vel[0] * ux + s.vel[1] * uz, vt = -s.vel[0] * uz + s.vel[1] * ux;
        const r2 = Math.max((me.radius || 0) + (other.radius || 0), r + vr * t), a = Math.atan2(uz, ux) + (vt / r) * t;
        gx = me.pos[0] + r2 * Math.cos(a);
        gz = me.pos[2] + r2 * Math.sin(a);
      }
      const limZ = lim + (window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0); // (the gun range: a long place)
      gx = Math.max(-lim, Math.min(lim, gx));
      gz = Math.max(-limZ, Math.min(limZ, gz));
      const sw = other.swinging, swing = other.swing;
      other = moved(other, gx - p[0], gz - p[2]);
      other.swinging = sw;
      other.swing = swing;
      // (and how fast it judges them to move, for its chase: Pace)
      other.vel = [s.vel[0] * (1 + (s.velErr || 0)), s.vel[1] * (1 + (s.velErr || 0))];
    }
    if (kind === "lost") {
      if (s.lostAt === null) { s.lostAt = now; s.lostYaw = me.yaw; }
    } else s.lostAt = null;
    // never seen nor heard: nothing where it looks
    if (!other) other = ghost(me, [me.pos[0] - 3 * Math.sin(me.yaw), 0, me.pos[2] - 3 * Math.cos(me.yaw)], null);
    // how far it judges them: off by its error along the line between them
    const err = s.err * (oneEye || (seen && seen.dim) ? ONE_EYE : 1);
    if (err && kind !== "blind") {
      const dx = other.pos[0] - me.pos[0], dz = other.pos[2] - me.pos[2], d = Math.hypot(dx, dz);
      const radii = (me.radius || 0) + (other.radius || 0);
      if (d > 1e-6) {
        const nd = Math.max(radii, d + err) - d;
        other = moved(other, dx / d * nd, dz / d * nd);
        if (kind === "sees") { other.swinging = seen.other.swinging; other.swing = seen.other.swing; }
      }
    }
    s.belief = { kind, since, age: Number.isFinite(since) ? now - since : null, heard, oneEye, blind, struck: s.struck, look: share };
    return { ...view, other };
  }

  // What it can act on: on memory or a noise it does not strike; lost, it
  // stands and turns round; blind, it goes to the noise and swings there
  // only on a fresh one in its reach (or a blow felt). Fleeing, cowering,
  // pleading and re-arming keep their goals. `m` is the plain mind's memory
  // (its pause: `nextAt`).
  function steer(s, d, view, m, now) {
    const b = s.belief;
    if (!b || !d || !view || !view.fighting || b.kind === "sees") return d;
    const me = view.self, out = { ...d, attack: null };
    if (d.intent === "helpless" || d.intent === "rearm") return out;
    if (b.kind === "lost") {
      out.goal = [me.pos[0], me.pos[2]];
      out.face = wrap(s.lostYaw + SEARCH_RATE * (now - s.lostAt) / 1000);
      out.pace = 0;
      out.dash = false;
      return out;
    }
    if (b.kind !== "blind") return out;
    const h = b.heard;
    if (!h) {
      out.goal = [me.pos[0], me.pos[2]];
      out.face = me.yaw;
      out.pace = 0;
      return out;
    }
    const dx = me.pos[0] - h.pos[0], dz = me.pos[2] - h.pos[2], dist = Math.hypot(dx, dz);
    const face = dist > 1e-9 ? Math.atan2(dx, dz) : me.yaw;
    const strikeAt = Math.max(0.7 * (me.reach || 0), (me.radius || 0) * 2);
    out.face = face;
    out.goal = dist > strikeAt ? [h.pos[0] + dx / dist * strikeAt, h.pos[2] + dz / dist * strikeAt] : [me.pos[0], me.pos[2]];
    out.pace = null;
    const fresh = now - h.noticeAt <= NEAR_MS;
    if (fresh && dist <= (me.reach || 0) + (me.radius || 0) && !me.swinging && now >= (m ? m.nextAt : 0) && Math.abs(wrap(face - me.yaw)) <= SWING_FACING) {
      out.attack = { kind: "light", holdMs: 0, height: AIM_CHEST, hand: me.hand === "left" ? "left" : "right" };
    }
    return out;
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
    create, reset, prime, figures, field, bearing, hear, struck, perceive, steer, note, on,
    EYE_OUT, EYE_IN, MEMORY_MS, SEES, SEEN_AT, DIM, FRESH_MS, ONE_EYE_LATE, ONE_EYE, GUESS_MS, VEL_MS, ERR_MS, NEAR_MS, TOUCH_M, PLACE, SEARCH_RATE, RUN_LOUD, REACT, AIM, REACT_FLOOR,
  };
})();
