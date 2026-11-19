// The live weapon (the force model, slice 1): outside a clicked swing a
// held weapon is always live. It has a turning of its own that trails the
// body's (the view never waits for it): the arm pushes it toward where the
// carried pose would put it, no harder than the arm's strength, and it
// turns as fast as that push over its resistance to turning allows; gravity
// pulls on its balance point. What it meets with real speed it hurts: the
// browser sends a `live` line (the strike line's shape, `live` for
// `strike`) and the server resolves the blow from the weapon's mass and the
// path's own speed (game/src/strike.rs, "The live weapon"). Pure functions
// of their arguments; the caller keeps each body's state.
//
// Units: kilograms, metres, seconds, radians. A weapon row's parts run
// along it in mm from its base (the end of the grip); the hand is
// `handMm` from the base: a spear's (its last zone a pointed piercing one)
// at the base itself, the rear hand; any other weapon's `grip_mm` behind it,
// as Attack.blade has it.
//
// The figures (each part a uniform rod along the weapon, its mass
// `Weapons.partGrams`):
//   mass M = Σ m;  balance d = Σ m (r1 + r2) / 2 / M;
//   resistance to turning about the hand I = Σ m (r1² + r1 r2 + r2²) / 3,
// r1, r2 the part's ends from the hand. The arm's push τ = ARM_PUSH_NM ×
// (TWO_HANDS with two hands on it) × strength (0..1, Wind.strength's).
// The most the weapon can be whirled: ω_max = √(2 (τ + M g |d|) / I × WHIRL)
// (all the push, and gravity, over half a turn); the server holds a
// claimed speed to the same figure.
// A blow at a point r from the hand moving at v (relative to the body
// met), v_ax of it along the weapon toward its point and v_perp across it:
//   momentum = ((M + BODY_SHARE_KG) × max(v_ax, 0) + min(M, I / r²) × v_perp)
//              × UNITS_PER_NS,
// in the units the server's thresholds use (a turning weapon presents
// I / r² at r: a hammer's head nearly all its mass, a blade's tip a third).
window.Live = (() => {
  // The arm's push on a held weapon, newton-metres, one hand (a plain
  // constant this slice; one figure for both fighters).
  const ARM_PUSH_NM = 40;
  // Two hands on a weapon push this many times as hard (a couple, two
  // places).
  const TWO_HANDS = 2;
  // Momentum units per kg·m/s: the game's one conversion, derived on the
  // server (force::units_per_kns, 37 699 thousandths): the broadsword's
  // keyed heavy slash by the swung model carries its stored 500. The
  // server judges every live blow with it; this copy is for the browser's
  // own estimates (a Rust test holds the two equal). Slice 1 had 42.
  const UNITS_PER_NS = 37.699;
  // What of the body is behind a weapon driven along its own length (a
  // braced spear, a walked-in point), kg.
  const BODY_SHARE_KG = 2;
  // Below this speed (m/s, relative, at the weapon's head) a contact is a
  // brush: nothing is sent.
  const MIN_SPEED = 0.6;
  // A live contact on one body waits this long after the last (ms), and
  // until the weapon has left that body (the browser's rule; the server
  // holds the gap too).
  const REPEAT_MS = 250;
  // The turn over which the arm can gather speed (radians): ω_max's.
  const WHIRL = Math.PI;
  const G = 9.81;
  // The edge leads: the wrist turns it into the travel at most this far
  // (radians), at this rate (rad/s), over this head speed (m/s) in full.
  const EDGE_MOST = Math.PI / 2, EDGE_RATE = 12, EDGE_FULL = 1.5;

  const finite = (x) => Number.isFinite(x);
  const lastZone = (row) => { const z = row && Array.isArray(row.zones) ? row.zones : []; return z.length ? z[z.length - 1] : row; };
  // Where the hand is along the row (mm from its base).
  function handMm(row) {
    const z = lastZone(row);
    return z && z.pointed && z.contact === "piercing" ? 0 : -(Number(row && row.grip_mm) || 0);
  }
  // The struck point: the middle of the weapon's head (its last zone), mm
  // from its base (where the blow is judged; where it sounds).
  function headMm(row) {
    const z = lastZone(row), len = Number(row && (row.length_mm ?? row.blade_mm)) || 0;
    if (z && finite(z.from_mm) && finite(z.to_mm)) return (z.from_mm + z.to_mm) / 2;
    return len / 2;
  }
  // Whether a row is live at all: a weapon with parts, not a shield's
  // plate and not the fists' soft zone.
  function lives(row) {
    if (!row || !Array.isArray(row.parts) || !row.parts.length || row.plate) return false;
    const zones = Array.isArray(row.zones) ? row.zones : [];
    return !zones.some((z) => z && z.soft);
  }

  // The weapon's figures from its parts: { mass (kg), balance (m from the
  // hand, toward the tip +), turn (kg·m², about the hand), hand (mm from
  // the base), head (m from the hand), reach (m, the tip from the hand) },
  // or null for a row that is not live. `materials` as the arms message
  // has them ({ name: { density } }).
  function inertia(row, materials) {
    if (!lives(row)) return null;
    const { Weapons } = window, h = handMm(row);
    let M = 0, first = 0, I = 0;
    for (const p of row.parts) {
      const g = Weapons.partGrams(p, materials || {});
      if (!(g > 0)) continue;
      const m = g / 1000, r1 = (p.from_mm - h) / 1000, r2 = (p.to_mm - h) / 1000;
      M += m;
      first += (m * (r1 + r2)) / 2;
      I += (m * (r1 * r1 + r1 * r2 + r2 * r2)) / 3;
    }
    if (!(M > 0) || !(I > 0)) return null;
    const len = Number(row.length_mm ?? row.blade_mm) || 0;
    return { mass: M, balance: first / M, turn: I, hand: h, head: (headMm(row) - h) / 1000, reach: (len - h) / 1000 };
  }

  // The arm's push on it (N·m): `grip` hands, `strength` 0..1.
  const push = (grip, strength) => ARM_PUSH_NM * (grip >= 2 ? TWO_HANDS : 1) * Math.max(0, Math.min(1, finite(strength) ? strength : 1));
  // The fastest it can be turned (rad/s) with push `tau`.
  const whirl = (fig, tau) => Math.sqrt((2 * (tau + fig.mass * G * Math.abs(fig.balance)) / fig.turn) * WHIRL);

  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  // A new trailing state: the weapon where the target is, at rest.
  const create = (yaw = 0, pitch = 0) => ({ yaw, pitch, wy: 0, wp: 0, ty: yaw, tp: pitch, edge: 0 });

  // The weapon follows the view up and down too (slice 1b): its pitch is
  // the carried pose's turned up (+) or down (−) about the shoulder by the
  // view's pitch, held to the arm's reach: LIFT_MOST up (the blade stands
  // above the shoulder, beside the head, not back over it) and DROP_MOST
  // down (the longest weapon's point, the spear's 1.6 m, stays above the
  // floor in front of the feet). Radians.
  const LIFT_MOST = 0.9, DROP_MOST = 0.6;
  // The pitch the arm aims a carried weapon at for a view pitch `p` (+ up).
  const aim = (p) => Math.max(-DROP_MOST, Math.min(LIFT_MOST, finite(p) ? p : 0));

  // One step of the trailing weapon, `dt` seconds (in place; returns `s`):
  // `target` { yaw, pitch } (radians, world: where the carried pose would
  // put it now), `fig` (inertia), `tau` (push), `elev` (the weapon's
  // elevation, radians: how hard gravity pulls on its balance). The arm's
  // torque is what would bring it to the target as fast as the push allows
  // and stop it there (and hold it against gravity), held to `tau`; the
  // weapon turns by that and by gravity over its resistance to turning, and
  // never faster than `whirl`. Long frames are split into steps of at most
  // STEP s; a step never plans past the target, so a long frame cannot fling
  // it. The target's own turning is followed. Nothing here touches the view.
  const STEP = 1 / 120;
  function step(s, target, fig, tau, dt, elev = 0) {
    if (!fig || !(dt > 0)) { s.yaw = target.yaw; s.pitch = target.pitch; s.wy = s.wp = 0; s.ty = target.yaw; s.tp = target.pitch; return s; }
    const n = Math.max(1, Math.ceil(dt / STEP)), h = dt / n;
    // the target's turning, spread over the frame
    const vty = wrap(target.yaw - s.ty) / dt, vtp = (target.pitch - s.tp) / dt;
    const I = fig.turn, alpha = tau / I, most = whirl(fig, tau);
    const grav = (fig.mass * G * fig.balance * Math.cos(elev)) / I; // (rad/s², pulling the pitch down)
    for (let i = 1; i <= n; i++) {
      const ty = s.ty + vty * h * i, tp = s.tp + vtp * h * i;
      const ey = wrap(ty - s.yaw), ep = tp - s.pitch, e = Math.hypot(ey, ep);
      // (what of the push can stop it on the way there once it is held up:
      // the stop is planned with it. Along a unit way u (u_p of it up), the
      // arm's turn −k u + gravity's hold, at most alpha: k = u_p grav +
      // √(alpha² − grav² (1 − u_p²)). Level, √(alpha² − grav²); on the way
      // down gravity fights the stop, down to alpha − grav. On the way up
      // it would help, but the stop is planned as level's (the weapon's
      // travel need not be along u: the plan must not count on gravity it
      // may not get). Never under a fifth of the push)
      const up = e > 0 ? Math.min(0, ep / e) : 0;
      const free = Math.max(up * grav + Math.sqrt(Math.max(alpha * alpha - grav * grav * (1 - up * up), 0)), alpha * 0.2);
      // the speed wanted toward the target: what can still be stopped there
      const toward = e > 0 ? Math.min(Math.sqrt(2 * free * e), e / h) : 0;
      const dy = e > 0 ? (ey / e) * toward + vty : vty, dp = e > 0 ? (ep / e) * toward + vtp : vtp;
      // the arm's torque (per unit I): to that speed this step, and holding
      // the weapon up against gravity, no more than its push
      let ay = (dy - s.wy) / h, ap = (dp - s.wp) / h + grav;
      const a = Math.hypot(ay, ap);
      if (a > alpha) { ay *= alpha / a; ap *= alpha / a; }
      s.wy += ay * h;
      s.wp += (ap - grav) * h;
      const w = Math.hypot(s.wy, s.wp);
      if (w > most) { s.wy *= most / w; s.wp *= most / w; }
      s.yaw = wrap(s.yaw + s.wy * h);
      // (the arm's reach stops it: no further up than LIFT_MOST, down than
      // DROP_MOST)
      s.pitch += s.wp * h;
      if (s.pitch > LIFT_MOST) { s.pitch = LIFT_MOST; s.wp = Math.min(0, s.wp); }
      if (s.pitch < -DROP_MOST) { s.pitch = -DROP_MOST; s.wp = Math.max(0, s.wp); }
    }
    s.ty = wrap(target.yaw); s.tp = target.pitch;
    return s;
  }
  // How far behind its target the weapon is (radians, the body's sense of
  // yaw: + toward the body's left), { yaw, pitch }.
  const lag = (s) => ({ yaw: wrap(s.yaw - s.ty), pitch: s.pitch - s.tp });
  // How far the arm turns the weapon from its carried pose (radians,
  // Attack.lagArm's): across, its lag behind the body's heading (the
  // carried pose already follows the heading); up and down, its whole
  // pitch (the carried pose does not follow the view's pitch).
  const offset = (s) => ({ yaw: wrap(s.yaw - s.ty), pitch: s.pitch });

  // How long (s) the weapon takes to come round `turn` radians when its
  // target jumps that far, to within `within` radians, stepping `dt`.
  // With `pitch` ({ from, to }, radians) the jump is up or down instead,
  // gravity pulling on it as on a weapon carried `elev0` above level
  // (0.4, main.js's first guess) turned by its pitch (a turn across is
  // timed level, as slice 1 timed it).
  function comeRound(fig, tau, turn = Math.PI / 2, within = 0.05, dt = 1 / 240, pitch = null, elev0 = 0.4) {
    const s = create(0, pitch ? pitch.from : 0), to = pitch ? { yaw: 0, pitch: pitch.to } : { yaw: turn, pitch: 0 };
    for (let t = dt, i = 0; i < 100000; i++, t += dt) {
      step(s, to, fig, tau, dt, pitch ? elev0 + s.pitch : 0);
      if (Math.hypot(wrap(to.yaw - s.yaw), to.pitch - s.pitch) <= within && Math.hypot(s.wy, s.wp) < 0.5) return t;
    }
    return Infinity;
  }

  // The momentum (units) of a blow at a point `r` m from the hand moving at
  // `v` (m/s, relative to the thing met) with the weapon's axis `axis`
  // (unit, toward the tip): see the header.
  function momentum(fig, r, v, axis) {
    if (!fig) return 0;
    const ax = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
    const perp = Math.hypot(v[0] - ax * axis[0], v[1] - ax * axis[1], v[2] - ax * axis[2]);
    const rr = Math.max(Math.abs(r), 1e-3), shown = Math.min(fig.mass, fig.turn / (rr * rr));
    return ((fig.mass + BODY_SHARE_KG) * Math.max(ax, 0) + shown * perp) * UNITS_PER_NS;
  }

  // The weapon's head (world) on the segment base..tip, for a row: the
  // point `headMm` along it.
  function headAt(row, base, tip) {
    const len = Number(row && (row.length_mm ?? row.blade_mm)) || 0, k = len > 0 ? headMm(row) / len : 1;
    return [0, 1, 2].map((j) => base[j] + (tip[j] - base[j]) * k);
  }

  // Each frame's live-contact bookkeeping for one fighter: { prev (last
  // frame's blade, base/tip world, and the other body's place then), armed
  // (body id -> false while the weapon is still in it after a contact),
  // last (body id -> ms of the last contact) }.
  const tracker = () => ({ prev: null, armed: new Map(), last: new Map() });
  // The path a contact is judged on (two samples, last frame's and this
  // one's, the earlier moved by how far the other body moved since, so the
  // path is the weapon's travel relative to it) and the relative speed of
  // its head (m/s), or null without a last frame.
  function relative(tr, row, blade, otherAt, dt) {
    const prev = tr.prev;
    if (!prev || !(dt > 0)) return null;
    const moved = otherAt && prev.otherAt ? [0, 1, 2].map((k) => otherAt[k] - prev.otherAt[k]) : [0, 0, 0];
    const back = (p) => [0, 1, 2].map((k) => p[k] + moved[k]);
    const s0 = { base: back(prev.base), tip: back(prev.tip) }, s1 = { base: blade.base.slice(), tip: blade.tip.slice() };
    const h0 = headAt(row, s0.base, s0.tip), h1 = headAt(row, s1.base, s1.tip);
    const v = [0, 1, 2].map((k) => (h1[k] - h0[k]) / dt);
    return { samples: [s0, s1], v, speed: Math.hypot(v[0], v[1], v[2]), moved };
  }
  // Whether a contact with body `id` may be sent now (`touching`: the
  // weapon meets it this frame; `speed` its head's relative speed): it
  // touches, armed (it has left the body since it last touched it) and
  // REPEAT_MS after the last contact sent; a pass is judged where it comes
  // in: fast enough, it is sent, else it is a brush, and either way the
  // body is disarmed until the weapon leaves it (a point eased in and then
  // dragged is not sent; nor is one drawn back out). A weapon out of the
  // body re-arms it.
  function may(tr, id, touching, speed, now) {
    if (!touching) { tr.armed.set(id, true); return false; }
    if (tr.armed.get(id) === false) return false;
    const last = tr.last.get(id);
    if (last !== undefined && now - last < REPEAT_MS) return false;
    tr.armed.set(id, false);
    if (!(speed >= MIN_SPEED)) return false;
    return true;
  }
  // A contact with body `id` was sent at `now`: disarmed until the weapon
  // leaves it.
  function sent(tr, id, now) { tr.armed.set(id, false); tr.last.set(id, now); }
  // Keep this frame's blade and the other body's place for the next.
  function keep(tr, blade, otherAt) { tr.prev = blade ? { base: blade.base.slice(), tip: blade.tip.slice(), otherAt: otherAt ? otherAt.slice() : null } : null; }
  // The live line: the strike line `line` (Cut.request's, attack `live`)
  // sent as `live`.
  const line = (strikeLine) => (typeof strikeLine === "string" && strikeLine.startsWith("strike ") ? `live ${strikeLine.slice(7)}` : null);
  // What leads the blow, for the line's variant and its sound: the point
  // (a pointed head travelling along the weapon), else the edge or the
  // blunt face.
  function contact(row, v, axis) {
    const z = lastZone(row), sp = Math.hypot(v[0], v[1], v[2]);
    const ax = sp > 0 ? (v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]) / sp : 0;
    if (z && z.pointed && ax > 0.7) return "point";
    return z && z.contact === "blunt" ? "blunt" : "edge";
  }

  // The edge leads: the wrist's turn of the weapon about its own axis
  // (radians, eased toward the turn that puts the item's edge, its +z,
  // into the head's travel `v` across the axis, by how fast it goes),
  // in place on `s.edge`; `edgeNow` the edge's world direction unturned,
  // `axis` the weapon's.
  function edgeTurn(s, edgeNow, axis, v, dt) {
    const ax = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
    const p = [v[0] - ax * axis[0], v[1] - ax * axis[1], v[2] - ax * axis[2]], sp = Math.hypot(p[0], p[1], p[2]);
    let want = 0;
    if (sp > 1e-3) {
      const c = (edgeNow[0] * p[0] + edgeNow[1] * p[1] + edgeNow[2] * p[2]) / sp;
      const x = [edgeNow[1] * p[2] - edgeNow[2] * p[1], edgeNow[2] * p[0] - edgeNow[0] * p[2], edgeNow[0] * p[1] - edgeNow[1] * p[0]];
      const sn = (x[0] * axis[0] + x[1] * axis[1] + x[2] * axis[2]) / sp;
      want = Math.max(-EDGE_MOST, Math.min(EDGE_MOST, Math.atan2(sn, c))) * Math.min(1, sp / EDGE_FULL);
    }
    const most = EDGE_RATE * Math.max(0, dt);
    s.edge += Math.max(-most, Math.min(most, want - s.edge));
    return s.edge;
  }
  // An item matrix (Attack.itemMatrix's, column-major: x the edge's
  // across, y along the weapon, z) turned `turn` radians about its own y
  // through its line (`side` m off it along x, swordMatrix's), in place.
  function rollMatrix(m, turn, side = 0) {
    if (!turn) return m;
    const c = Math.cos(turn), s = Math.sin(turn);
    for (let r = 0; r < 3; r++) {
      const x = m[r], z = m[8 + r];
      m[12 + r] -= x * side;
      m[r] = c * x - s * z;
      m[8 + r] = s * x + c * z;
      m[12 + r] += m[r] * side;
    }
    return m;
  }

  // The clone's care near a live weapon (the minimum it needs: it neither
  // walks onto a point held at it nor freezes before one): whether the
  // other's weapon `blade` ({ base, tip }, world) comes within `radius` +
  // WARY_M of a body standing at `pos` (across the floor, where the blade
  // is at a body's height) and its `goal` (optional, [x, y, z]: where it
  // walks) is nearer the blade's base (the hand that holds it: onto the
  // point, along the edge toward its holder) than it is. Wary, it closes no faster than
  // CREEP (m/s, under MIN_SPEED: a point it meets so is a brush) and does
  // not dash in; stepping back, aside or round, it goes as it would; once
  // its body is within `radius` of the blade it has eased past it.
  // (BODY_REACH: how far out from its middle a standing body meets a
  // blade, its arms' outside, m)
  const WARY_M = 0.1, CREEP = 0.45, BODY_LOW = 0.1, BODY_HIGH = 1.9, BODY_REACH = 0.35;
  function gap(pos, blade) {
    const a = blade.base, b = blade.tip, dx = b[0] - a[0], dz = b[2] - a[2], dd = dx * dx + dz * dz;
    const t = dd > 0 ? Math.max(0, Math.min(1, ((pos[0] - a[0]) * dx + (pos[2] - a[2]) * dz) / dd)) : 0;
    return Math.hypot(pos[0] - (a[0] + dx * t), pos[2] - (a[2] + dz * t));
  }
  function wary(pos, blade, radius = BODY_REACH, goal = null) {
    if (!pos || !blade) return false;
    const a = blade.base, b = blade.tip;
    if (Math.max(a[1], b[1]) < BODY_LOW || Math.min(a[1], b[1]) > BODY_HIGH) return false;
    // (only on the way in: once the body is past the edge or point, the
    // pass was eased in as a brush and is over, Live.may)
    const now = gap(pos, blade);
    if (!(now < radius + WARY_M) || now < radius) return false;
    const toBase = (p) => Math.hypot(p[0] - a[0], p[2] - a[2]);
    return !goal || toBase(goal) < toBase(pos) - 1e-3;
  }

  // ---- meetings of weapons (the force model, slice 3) ----
  // Any two weapons that touch exchange momentum: the server judges who is
  // stopped and what the blow keeps (game/src/clash.rs, moving_brings);
  // here, what each weapon's trailing state takes from it, so a weapon
  // that loses is seen and felt: it swings away by the impulse it got,
  // against its own resistance to turning, and its holder's arm, no
  // stronger than ever, brings it back (Live.step).
  // How much of the closing speed comes back apart (a restitution: steel
  // on steel, a dull ring rather than a bounce; plain constant).
  const BOUNCE = 0.3;
  // What a weapon presents at a point `r` m from the hand (kg): a turning
  // weapon's I / r², at most all of it (the blow's rule, live and clash).
  function presented(fig, r) {
    if (!fig) return 0;
    const rr = Math.max(Math.abs(r), 1e-3);
    return Math.min(fig.mass, fig.turn / (rr * rr));
  }
  // Two weapons meet: `a` { m (kg presented), u (m/s, its point's speed
  // along the blow's travel) } and `d` { m (Infinity: braced, a raised
  // guard), w (m/s, its point's speed along the same travel, signed: −
  // into the blow) }. Momentum is exchanged by the closing speed (none
  // when they are parting) and the masses: J = (1 + BOUNCE) μ (u − w), μ
  // the reduced mass (a braced guard's: the blow's own). Returns { J
  // (kg·m/s, pushing `d` along the travel and `a` back), dvA, dvD (m/s,
  // each one's point's change along the travel), kept (the share of `a`'s
  // speed it goes on with, ≤ 1; negative: bounced back) }.
  function exchange(a, d) {
    const ma = Math.max(1e-6, a.m), md = d.m === Infinity ? Infinity : Math.max(1e-6, d.m);
    const mu = md === Infinity ? ma : (ma * md) / (ma + md);
    const closing = Math.max(0, (a.u || 0) - (d.w || 0));
    const J = (1 + BOUNCE) * mu * closing;
    const dvA = -J / ma, dvD = md === Infinity ? 0 : J / md;
    return { J, dvA, dvD, kept: a.u > 0 ? (a.u + dvA) / a.u : 1 };
  }
  // A weapon's trailing state `s` takes an impulse `J` (kg·m/s) along the
  // world direction `dir` (unit) at `r` m from the hand, the weapon's axis
  // `axis` (unit, world): its turning changes by J r / I, across (yaw:
  // the share of `dir` along the way a turn to the left moves it) and up
  // (pitch: `dir`'s upward share). In place; returns `s`. The step then
  // holds it to the fastest it can turn and the arm brings it round.
  function knock(s, fig, r, dir, J, axis) {
    if (!s || !fig || !(J !== 0) || !Number.isFinite(J)) return s;
    const h = Math.hypot(axis[0], axis[2]);
    const across = h > 1e-6 ? (dir[0] * axis[2] - dir[2] * axis[0]) / h : 0;
    const k = (J * r) / fig.turn;
    s.wy += k * across;
    s.wp += k * dir[1];
    return s;
  }
  // How long (s) a weapon at rest on its target takes, after a knock that
  // turns it at `w0` rad/s across, to come back within `within` rad of the
  // target and at rest (its holder's push `tau`), and how far it went
  // (rad). Level, as comeRound times a turn.
  function comeBack(fig, tau, w0, within = 0.05, dt = 1 / 240) {
    const s = create(0, 0), to = { yaw: 0, pitch: 0 };
    s.wy = w0;
    let most = 0;
    for (let t = dt, i = 0; i < 100000; i++, t += dt) {
      step(s, to, fig, tau, dt, 0);
      most = Math.max(most, Math.abs(s.yaw));
      if (Math.abs(wrap(s.yaw)) <= within && Math.hypot(s.wy, s.wp) < 0.5 && t > dt) return { t, most };
    }
    return { t: Infinity, most };
  }
  // The point of segment a0..a1 and of b0..b1 nearest each other:
  // { ta, tb (0..1 along each), d (m) }.
  function closest(a0, a1, b0, b1) {
    const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
    const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const u = sub(a1, a0), v = sub(b1, b0), w = sub(a0, b0);
    const A = dot(u, u), B = dot(u, v), C = dot(v, v), D = dot(u, w), E = dot(v, w), den = A * C - B * B;
    const clamp = (x) => Math.max(0, Math.min(1, x));
    let ta = den > 1e-12 ? clamp((B * E - C * D) / den) : 0;
    let tb = C > 1e-12 ? clamp((B * ta + E) / C) : 0;
    ta = A > 1e-12 ? clamp((B * tb - D) / A) : 0;
    const p = [0, 1, 2].map((k) => a0[k] + u[k] * ta), q = [0, 1, 2].map((k) => b0[k] + v[k] * tb);
    return { ta, tb, d: Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) };
  }
  // The `L` weapon tail's state for a met weapon moving live (Cut.request):
  // its hand and its solid's ends' velocities (mm/s, whole) in the path's
  // frame; null when it is not moving at all.
  function tail(hand, travel) {
    if (!travel || !travel.base || !travel.tip) return null;
    const r = (v) => v.map((x) => Math.round(x) || 0);
    const base = r(travel.base), tip = r(travel.tip);
    if (![...base, ...tip].some((x) => x !== 0)) return null;
    return { hand: hand === "left" ? "left" : "right", live: { base, tip } };
  }

  return {
    BOUNCE, presented, exchange, knock, comeBack, closest, tail,
    WARY_M, CREEP, BODY_REACH, wary,
    ARM_PUSH_NM, TWO_HANDS, UNITS_PER_NS, BODY_SHARE_KG, MIN_SPEED, REPEAT_MS, WHIRL, G, LIFT_MOST, DROP_MOST,
    handMm, headMm, lives, inertia, push, whirl, create, step, lag, offset, aim, comeRound, momentum, headAt,
    tracker, relative, may, sent, keep, line, contact, edgeTurn, rollMatrix, wrap,
  };
})();
