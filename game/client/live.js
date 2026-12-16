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
  const UNITS_PER_NS = 37.922;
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
    // (a spear's point: not a pick head nor a short point, weapons batch 2)
    const A = window.Attack, st = A && A.style ? A.style(row) : null;
    const spear = st ? st === "spear" || st === "spear1" : z && z.pointed && z.contact === "piercing";
    return spear ? 0 : -(Number(row && row.grip_mm) || 0);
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

  // (fix 8, 2026-12-09) Whether a swing of `row` is stopped by the walls
  // and the floor: a live weapon's (lives), and a fist's or a glove's (a
  // soft zone: the hand itself meets the wall, and marks nothing).
  function meetsWalls(row) {
    if (lives(row)) return true;
    return !!row && !row.plate && (Array.isArray(row.zones) ? row.zones : []).some((z) => z && z.soft);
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
  // (stats and builds, slice 1: `pushPm`, the body's arm per mille of the
  // default's, its figures' muscle; absent or 1000, the default arm)
  const push = (grip, strength, pushPm) => ARM_PUSH_NM * (grip >= 2 ? TWO_HANDS : 1) * Math.max(0, Math.min(1, finite(strength) ? strength : 1)) * (Number(pushPm) > 0 && Number(pushPm) !== 1000 ? Number(pushPm) / 1000 : 1);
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
  // (Deathmatch fix-ups: `other`, the other body's id, and null too when
  // last frame's was another body's: a weapon judged against one body and
  // then the next is not a weapon that moved by the distance between them.)
  function relative(tr, row, blade, otherAt, dt, other) {
    const prev = tr.prev;
    if (!prev || !(dt > 0) || prev.other !== other) return null;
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
  function keep(tr, blade, otherAt, other) { tr.prev = blade ? { base: blade.base.slice(), tip: blade.tip.slice(), otherAt: otherAt ? otherAt.slice() : null, other } : null; }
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

  // ---- walls and floor (the force model, slice 5) ----
  // The place (Place: the arena, slice 1, its blocks; the old room was a
  // box, the floor at y = 0 and four walls at ±12 m, 4 m high: Place.FLAT).
  // A held weapon meets its surfaces: an edge or a blunt face is stopped
  // there (it does not pass through, its turning into the surface is lost
  // and it comes back WALL_BOUNCE of it), and a point driven in along the
  // weapon faster than STICK_SPEED sticks until it is pulled free. (The
  // arena, slice 4: the server marks the place by the `stone` line, and the
  // block's material decides whether a point sticks or an edge bites:
  // `sticks`, `bites`.) Plain constants, as slices 1-4's.
  // (the old room's, for what still reads them: Place.flat()'s half and its walls' height)
  const ARENA_HALF = 12, WALL_TOP = 4;
  // The weapon's half-thickness (m): a surface is met this far before the
  // weapon's line reaches it (a voxel's half).
  const SKIN = 0.01;
  // What of the speed into a wall or the floor comes back (a dull knock,
  // less than steel on steel's BOUNCE).
  const WALL_BOUNCE = 0.2;
  // A point sticks when it goes in along the weapon (its travel within
  // STICK_COS of the axis, the axis into the surface as much) at least this
  // fast (m/s): a thrust or a run sticks it, a walk or a slow touch does not.
  const STICK_SPEED = 3.5, STICK_COS = 0.82;
  // How deep a stuck point is held in (m: seen to be in, not on).
  const EMBED = 0.03;
  // Pulling it free (s): PULL_LEAST, and PULL_PER for each STICK_SPEED it
  // went in with, against one fresh hand's push (two hands, or a stronger
  // arm, take that much less), held to PULL_LEAST..PULL_MOST: a punishment,
  // not a lockout.
  const PULL_LEAST = 0.3, PULL_PER = 0.25, PULL_MOST = 1.2;
  // While stuck its holder may turn its look this far from the weapon
  // (radians) and step this far further from it than when it stuck (m);
  // past either, or at a click, the pull begins.
  const LOOK_PULL = 0.9, REACH_PULL = 0.25;
  // A trailing weapon nearer a surface than this (m) is watched by its
  // holder's arm (`against`): it is stopped before it goes in.
  const NEAR_WALL = 0.3;
  // The most one frame's hold turns the weapon back (radians): a point
  // pressed straight at a wall skids aside rather than flicking round.
  const HOLD_MOST = 0.3;

  // How far a point `p` is out of the arena (m: + out, − clear): how deep
  // in a block it is, or how near a surface it faces (Place.outPoint: the
  // old room's floor and walls give what they gave), the surface's normal
  // (pointing into it, out of the room) and name ("floor": a top).
  function outPoint(p, place = window.Place.current()) {
    return window.Place.outPoint(place, p);
  }
  // How far the weapon `blade` ({ base, tip }, world m) is out of the
  // arena: the deeper of its two ends; with both clear, where its length
  // first meets a block (a post or a rail across the blade), SKIN deep.
  // { depth, end ("tip" | "base"), at (that end), normal, surface }.
  function outOf(blade, place = window.Place.current()) {
    const a = outPoint(blade.tip, place), b = outPoint(blade.base, place);
    const o = a.depth >= b.depth ? { ...a, end: "tip", at: blade.tip.slice() } : { ...b, end: "base", at: blade.base.slice() };
    if (o.depth > 0) return o;
    const m = window.Place.segment(place, blade.base, blade.tip);
    if (!m) return o;
    const n = m.normal.map((v) => -v || 0);
    return { depth: SKIN, normal: n, surface: n[1] < -0.5 ? "floor" : "wall", end: "tip", at: m.at, block: m.block };
  }
  // Where between blades `b0` and `b1` (each end moving straight between
  // them) the weapon first goes out: the share 0..1 of the way, or −1
  // when it does not, or when `b0` is already out (a weapon that starts in
  // a wall is not stopped by it: only one that comes in from the arena).
  // An end that ends in a block is found by halving (as the old room's
  // walls were); one that passed through a thin block on the way (a post,
  // a rail), or the blade's length meeting one, is found along its line.
  const CROSS_LOOKS = 8;
  function crossing(b0, b1, place = window.Place.current()) {
    if (!b0 || !b1 || outOf(b0, place).depth > 0) return -1;
    let g = Infinity;
    for (const end of ["tip", "base"]) {
      const p0 = b0[end], p1 = b1[end];
      if (outPoint(p1, place).depth <= 0) continue;
      // (each surface's depth is straight along the way: the first that
      // passes 0)
      let lo = 0, hi = 1;
      for (let i = 0; i < 20; i++) {
        const m = (lo + hi) / 2, q = [0, 1, 2].map((k) => p0[k] + (p1[k] - p0[k]) * m);
        if (outPoint(q, place).depth > 0) hi = m; else lo = m;
      }
      g = Math.min(g, hi);
    }
    if (g !== Infinity) return g;
    for (const end of ["tip", "base"]) {
      const m = window.Place.segment(place, b0[end], b1[end]);
      if (m) g = Math.min(g, m.t);
    }
    if (g === Infinity) {
      // (the blade's length swept through something thin: looked for a
      // CROSS_LOOKS'th of the way at a time, then halved down to it)
      for (let k = 1; k <= CROSS_LOOKS && g === Infinity; k++) {
        if (!(outOf(blend(b0, b1, k / CROSS_LOOKS), place).depth > 0)) continue;
        let lo = (k - 1) / CROSS_LOOKS, hi = k / CROSS_LOOKS;
        for (let i = 0; i < 16; i++) {
          const m = (lo + hi) / 2;
          if (outOf(blend(b0, b1, m), place).depth > 0) hi = m; else lo = m;
        }
        g = hi;
      }
    }
    return g === Infinity ? -1 : g;
  }
  // (fix 8, 2026-12-09: a blow on a wall or the floor stops or glances,
  // as a blow on armour does) The share of a blow's speed that must go
  // into the surface for it to stop there: less, it grazes the surface and
  // glances along it (the knob `wall.glance_pm`, set by the page:
  // KNOBS.glance).
  const KNOBS = { glance: 0.35 };
  // How a swing's sweep from `b0` to `b1` meets the surface it crosses at
  // `g` (crossing's): { end (the end that meets it), normal (into it),
  // surface, block, v (that end's travel over the sweep, m), into (its
  // share into the surface, 0..1), glance (into under KNOBS.glance) }.
  function meeting(b0, b1, g) {
    const deeper = outOf(blend(b0, b1, Math.min(1, g + 1e-3))), end = deeper.end, n = deeper.normal;
    const v = [0, 1, 2].map((k) => b1[end][k] - b0[end][k]), sp = Math.hypot(v[0], v[1], v[2]);
    const into = sp > 0 ? Math.max(0, v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) / sp : 1;
    return { end, normal: n, surface: deeper.surface, block: deeper.block, v, into, glance: into < KNOBS.glance };
  }
  // The blade between `b0` and `b1`, `g` of the way.
  const blend = (b0, b1, g) => ({ base: [0, 1, 2].map((k) => b0.base[k] + (b1.base[k] - b0.base[k]) * g), tip: [0, 1, 2].map((k) => b0.tip[k] + (b1.tip[k] - b0.tip[k]) * g) });
  // A path's samples (a strike's, in order) cut short where the weapon
  // first goes out of the arena from inside it: the samples before, and
  // the one where it meets the surface; the rest is past the stop and is
  // not sent (the server never judges a blow beyond a wall). Returns the
  // samples (the same array when nothing is cut) and `kept`, how many of
  // the path's intervals remain (a share of them: the last one partly).
  // (fix 8, 2026-12-09) A crossing that only grazes the surface glances
  // off it (`glances`) and does not cut the path.
  function cutAtWalls(samples) {
    if (!Array.isArray(samples) || samples.length < 2) return { samples, kept: samples ? samples.length - 1 : 0, cut: false };
    for (let i = 1; i < samples.length; i++) {
      const g = crossing(samples[i - 1], samples[i]);
      if (g < 0 || meeting(samples[i - 1], samples[i], g).glance) continue;
      const at = blend(samples[i - 1], samples[i], g);
      const out = samples.slice(0, i).concat([{ ...samples[i], base: at.base, tip: at.tip }]);
      return { samples: out, kept: i - 1 + g, cut: true, at: i };
    }
    return { samples, kept: samples.length - 1, cut: false };
  }
  // Whether a point meeting a surface sticks: the weapon has a pointed head
  // (its last zone), the end met is its tip, and it goes in along its own
  // length: its tip's velocity `v` (m/s, world) at least STICK_SPEED along
  // the weapon's `axis` (unit, toward the tip) within STICK_COS of it, the
  // axis into the surface (outward `normal`) as much.
  // (the arena, slice 4) `matter`: the met block's material's row
  // (Place.matterOf): with one, a point sticks only in what bites (timber,
  // earth: its `bite` above 0); without (the old room, a place with no
  // matter rows), as it always did.
  function sticks(row, end, v, axis, normal, matter = null) {
    const z = lastZone(row);
    if (!z || !z.pointed || end !== "tip") return false;
    if (matter && !(matter.bite > 0)) return false;
    const sp = Math.hypot(v[0], v[1], v[2]), along = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
    const into = axis[0] * normal[0] + axis[1] * normal[1] + axis[2] * normal[2];
    return along >= STICK_SPEED && sp > 0 && along / sp >= STICK_COS && into >= STICK_COS;
  }
  // (the arena, slice 4) Whether a clicked swing's edge bites into what it
  // met and lodges there: the met block's material bites (`matter.bite`,
  // m/s, above 0: timber, earth), the weapon leads with an edge where it
  // met (its last zone edged), and it went into the surface (outward
  // `normal`) at least that fast, across its own `axis` more than along it
  // (a cut, not a thrust: a thrust sticks by `sticks`).
  function bites(row, v, axis, normal, matter) {
    if (!matter || !(matter.bite > 0)) return false;
    const z = lastZone(row);
    if (!z || z.contact !== "edged") return false;
    const sp = Math.hypot(v[0], v[1], v[2]), into = v[0] * normal[0] + v[1] * normal[1] + v[2] * normal[2];
    const along = Math.abs(v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]);
    return sp > 0 && into >= matter.bite && along < into;
  }
  // How long (ms) pulling a point free takes: in at `speed` m/s, the arm's
  // push `tau` (N·m, `push`: two hands push twice as hard, a tired arm
  // less).
  function pullMs(speed, tau) {
    const t = PULL_LEAST + (PULL_PER * Math.max(0, speed) / STICK_SPEED) * (ARM_PUSH_NM / Math.max(1e-6, tau));
    return Math.round(1000 * Math.max(PULL_LEAST, Math.min(PULL_MOST, t)));
  }
  // How a point `p` (world) of a weapon turned about its holder's shoulder
  // `sh` moves for each radian of the trailing state's yaw and pitch (the
  // arm's turn, Attack.lagArm: yaw about up, + to the body's left; pitch
  // about the body's right, + up), the body facing `yaw` (its forward
  // −(sin, 0, cos), its right (cos, 0, −sin)): { dy, dp } (m per radian).
  function turnGrad(p, sh, yaw) {
    const r = [p[0] - sh[0], p[1] - sh[1], p[2] - sh[2]];
    const a = [Math.cos(yaw), 0, -Math.sin(yaw)];
    return {
      dy: [r[2], 0, -r[0]],
      dp: [-a[2] * r[1], a[2] * r[0] - a[0] * r[2], a[0] * r[1]],
    };
  }
  // What a trailing weapon's arm knows of the surface it is near, from
  // this frame's `blade` (as drawn from the state `s`), its holder's
  // shoulder `sh` and facing `yaw`, and the body's place `pos`: { depth
  // (m: + in the surface), g ([yaw, pitch]: m outward per radian), normal,
  // surface, end, at, yaw, pitch (the state's), pos }; null when the
  // weapon is clear of every surface by NEAR_WALL.
  function wallOf(s, blade, sh, yaw, pos) {
    const o = outOf(blade);
    if (!(o.depth > -NEAR_WALL)) return null;
    const { dy, dp } = turnGrad(o.at, sh, yaw), n = o.normal;
    const g = [dy[0] * n[0] + dy[1] * n[1] + dy[2] * n[2], dp[0] * n[0] + dp[1] * n[1] + dp[2] * n[2]];
    return { depth: o.depth, g, normal: n, surface: o.surface, end: o.end, at: o.at, yaw: s.yaw, pitch: s.pitch, pos: pos ? pos.slice() : null, block: o.block };
  }
  // The trailing state `s` (just stepped) held out of the surface `wall`
  // (wallOf's, last frame's), the body now at `pos`: where it would now be
  // in the surface (last frame's depth, what the body has moved toward it
  // and what the state has turned), it is turned back to the surface
  // (along its gradient, at most HOLD_MOST), its turning into it lost and
  // WALL_BOUNCE of it given back. In place. Returns { depth (before the
  // hold), speed (m/s it came in at; 0 when it was not coming in) } or
  // null when nothing was held.
  function against(s, wall, pos) {
    if (!s || !wall) return null;
    const [gy, gp] = wall.g, g2 = gy * gy + gp * gp, n = wall.normal;
    const moved = pos && wall.pos ? (pos[0] - wall.pos[0]) * n[0] + (pos[1] - wall.pos[1]) * n[1] + (pos[2] - wall.pos[2]) * n[2] : 0;
    const d = wall.depth + moved + gy * wrap(s.yaw - wall.yaw) + gp * (s.pitch - wall.pitch);
    if (!(d > 0) || !(g2 > 1e-6)) return null;
    let ty = (gy * d) / g2, tp = (gp * d) / g2;
    const t = Math.hypot(ty, tp);
    if (t > HOLD_MOST) { ty *= HOLD_MOST / t; tp *= HOLD_MOST / t; }
    s.yaw = wrap(s.yaw - ty);
    s.pitch -= tp;
    const vin = s.wy * gy + s.wp * gp; // (m/s outward, of the end that meets it)
    if (vin > 0) {
      const k = ((1 + WALL_BOUNCE) * vin) / g2;
      s.wy -= k * gy;
      s.wp -= k * gp;
    }
    return { depth: d, speed: Math.max(0, vin) };
  }
  // The turn (radians, { yaw, pitch }) that best brings point `p` (the
  // stuck weapon's tip as drawn) to `want` (where it stuck), turning
  // about the shoulder `sh` with the body facing `yaw` (least squares on
  // turnGrad), at most HOLD_MOST: a stuck weapon is held where it stuck
  // while its holder moves within reach.
  function holdAt(p, want, sh, yaw) {
    const { dy, dp } = turnGrad(p, sh, yaw), e = [want[0] - p[0], want[1] - p[1], want[2] - p[2]];
    const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    const A = dot(dy, dy), B = dot(dy, dp), C = dot(dp, dp), u = dot(dy, e), v = dot(dp, e), det = A * C - B * B;
    if (!(Math.abs(det) > 1e-9)) return { yaw: 0, pitch: 0 };
    let y = (C * u - B * v) / det, q = (A * v - B * u) / det;
    const t = Math.hypot(y, q);
    if (t > HOLD_MOST) { y *= HOLD_MOST / t; q *= HOLD_MOST / t; }
    return { yaw: y, pitch: q };
  }
  // A stuck weapon (`stuck`: { at (the stuck point), sh (the shoulder
  // then), yaw (the state's yaw then), pullAt (ms: the pull begun; null
  // not yet), pullMs }) is let go of at `now` when its pull has run.
  // `pulls`: whether its holder pulls now: a click (`click`), a look more
  // than LOOK_PULL from it (`lookYaw` against `stuck.yaw`, world), or the
  // shoulder `sh` REACH_PULL further from the point than when it stuck.
  function pulls(stuck, { click = false, lookYaw = null, sh = null } = {}) {
    if (!stuck || stuck.pullAt !== null) return false;
    if (click) return true;
    if (Number.isFinite(lookYaw) && Number.isFinite(stuck.yaw) && Math.abs(wrap(lookYaw - stuck.yaw)) > LOOK_PULL) return true;
    if (sh && stuck.sh) {
      const d = (p) => Math.hypot(p[0] - stuck.at[0], p[1] - stuck.at[1], p[2] - stuck.at[2]);
      if (d(sh) > d(stuck.sh) + REACH_PULL) return true;
    }
    return false;
  }
  const freed = (stuck, now) => !!stuck && stuck.pullAt !== null && now >= stuck.pullAt + stuck.pullMs;
  // Where a point sticks: met at `at` (world), held EMBED in along `axis`.
  const embedAt = (at, axis) => [0, 1, 2].map((k) => at[k] + axis[k] * EMBED);
  // The clone's care by a wall (its mind is not trapped there): for
  // SHY_MS after a swing of its was stopped by a surface before it met
  // anyone, it orders no blow and its goal (`goal`, [x, z]) is moved
  // SHY_M off that wall (`normal`, outward), held inside the arena.
  const SHY_MS = 1200, SHY_M = 0.8;
  function shyGoal(goal, normal, limit = window.Place.current().half - 0.6) {
    if (!goal || !normal) return goal;
    const c = (x) => Math.max(-limit, Math.min(limit, x));
    const zl = limit + (window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0), cz = (z) => Math.max(-zl, Math.min(zl, z)); // (the gun range: a long place)
    return [c(goal[0] - normal[0] * SHY_M), cz(goal[1] - normal[2] * SHY_M)];
  }

  // (items as matter, slice 2b) The `stone` line telling the server that
  // body `id`'s weapon in `hand` ("left" | "right") met stone: the attack
  // it swung (null: a live weapon, `-`), the end that met (`end`: "tip"
  // 1000 along it, "base" 0), how nearly along its own `axis` (unit) it
  // travelled at velocity `v` (m/s) × 1000, how fast (mm/s), and which
  // surface (Live.outOf's "floor" or "wall" and its `normal`, into it): 0
  // the floor, 1 the +x wall, 2 −x, 3 +z, 4 −z, as paint numbers them, 5
  // an underside (the arena, slice 4). With `block` (slice 4: the block it
  // met, a number of the server's place), it is named last: the server
  // judges the block too.
  function stoneLine(id, hand, attack, end, v, axis, surface, normal, block = null) {
    const speed = Math.hypot(v[0], v[1], v[2]);
    const cos = speed > 0 ? Math.abs(v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]) / speed : 0;
    const s = surface === "floor" ? 0 : normal[1] > 0.5 ? 5 : normal[0] > 0 ? 1 : normal[0] < 0 ? 2 : normal[2] > 0 ? 3 : 4;
    const tail = Number.isInteger(block) && block >= 0 ? ` ${block}` : "";
    return `stone ${id} ${hand === "left" ? 0 : 1} ${attack || "-"} ${end === "tip" ? 1000 : 0} ${Math.min(1000, Math.round(cos * 1000))} ${Math.min(1000000, Math.round(speed * 1000))} ${s}${tail}`;
  }
  // (the arena, slice 4) The surface number of a face met (stoneLine's),
  // from its `normal` into it.
  const surfaceOf = (normal) => (normal[1] < -0.5 ? 0 : normal[1] > 0.5 ? 5 : normal[0] > 0 ? 1 : normal[0] < 0 ? 2 : normal[2] > 0 ? 3 : 4);

  return {
    stoneLine, surfaceOf, bites,
    ARENA_HALF, WALL_TOP, SKIN, WALL_BOUNCE, STICK_SPEED, STICK_COS, EMBED, PULL_LEAST, PULL_PER, PULL_MOST, LOOK_PULL, REACH_PULL, NEAR_WALL, HOLD_MOST, SHY_MS, SHY_M,
    outPoint, outOf, crossing, blend, cutAtWalls, meeting, KNOBS, sticks, pullMs, turnGrad, wallOf, against, holdAt, pulls, freed, embedAt, shyGoal,
    BOUNCE, presented, exchange, knock, comeBack, closest, tail,
    WARY_M, CREEP, BODY_REACH, wary,
    ARM_PUSH_NM, TWO_HANDS, UNITS_PER_NS, BODY_SHARE_KG, MIN_SPEED, REPEAT_MS, WHIRL, G, LIFT_MOST, DROP_MOST,
    handMm, headMm, lives, meetsWalls, inertia, push, whirl, create, step, lag, offset, aim, comeRound, momentum, headAt,
    tracker, relative, may, sent, keep, line, contact, edgeTurn, rollMatrix, wrap,
  };
})();
