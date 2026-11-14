// The bout's glue between a body's swing and the strike it sends: a
// fighter's record (what main.js keeps per attacker), the bodies it may
// hit, and the strike line it builds for a contact. Pure: nothing here
// sends, draws or keeps state; main.js owns the fighters and the socket.
window.Bout = (() => {
  // A fighter: body `id` fighting body `other`. Its swing state is what the
  // player's globals were (`swing`, `early`, `seq` the last swing's number,
  // `cut`); the rest the caller fills each frame: `rec` (its mortal
  // record), `pose`, `root` (Motion.root), `angles` and `bones` (this
  // frame's posed; null when not posed), `grasp` ({ left, right }: which
  // hands grasp, its caps), `crumpled`, `locked`, `velocity` and `position`
  // (world, m/s and m), and `paints` (its weapon takes blood stains).
  // `order`: what it is told to swing when its swing is not the player's
  // keys' ({ kind, holdUntil, height }: `input`), null when none; `heard`:
  // a swing of its began this frame (its noise, once its hand is posed).
  function fighter(id, other) {
    return {
      id, other, swing: null, early: null, seq: 0, cut: null, order: null, heard: false,
      rec: null, pose: null, root: null, angles: null, bones: null,
      grasp: { left: true, right: true }, crumpled: false, locked: false,
      velocity: [0, 0, 0], position: [0, 0, 0], paints: false,
    };
  }

  // The placed bodies (`all`, entries with an `id`) fighter `f` may hit:
  // every body but its own, and the pieces whose kind (`kindOf(id)`) is 1;
  // other loose bodies cannot be struck.
  function placed(all, f, kindOf) {
    const loose = window.Pieces.FIRST_LOOSE;
    return all.filter((v) => (v.id < loose ? v.id !== f.id : kindOf(v.id) === 1));
  }

  // Fighter `f`'s horizontal speed toward `target` (world), m/s (never negative).
  function speedToward(f, target) {
    const p = f.position, v = f.velocity;
    const dx = target[0] - p[0], dz = target[2] - p[2], d = Math.hypot(dx, dz);
    return d > 0 ? Math.max(0, (v[0] * dx + v[2] * dz) / d) : 0;
  }

  // The strike fighter `f`'s swing sends for the contact at `u` of the
  // active stage (`first`: on the active stage's first frame), at `now`
  // with weapon row `weapon`. A punch's path carries on past the active
  // stage (Attack.carryThrough); a thrust or a punch whose head was already
  // inside a body on that first frame starts outside the skin
  // (Cut.fromSkin). Either adds samples, each the same share of time.
  // `env` = { rig, bodies (the placed bodies `f` may hit: `placed`),
  // target(body) (its strike target entry, or null: not struck), voxelMm,
  // thrustCos, pathSamples }. Returns { line, targets, samples, travel (the
  // blade's direction at the contact), at (where its blow sounds: the
  // weapon's head at the first sample), charge, blunt, uAt, uEnd (u where
  // the sent path starts and ends) }, or null when nothing it may strike is
  // in reach. Cut.request's throw is not caught. Sends and changes nothing.
  function strikeLine(f, env, now, weapon, u, first) {
    const { Attack, Cut, Weapons } = window;
    const swing = f.swing, rig = env.rig, voxelMm = env.voxelMm;
    const reach = Cut.reach(weapon, voxelMm, Attack.drivesIn(swing, weapon));
    const stroke = Attack.path(rig, f.root, f.angles, weapon, swing, u, env.pathSamples);
    let samples = Attack.carryThrough(stroke, weapon, Weapons.style(weapon) === "fists" ? Attack.endTravel(rig, f.root, f.angles, weapon, swing) : null);
    Cut.markThrust(samples, reach, env.thrustCos, voxelMm); // (a point thrusts only where it travels along its axis)
    const after = samples.length - stroke.length;
    let near = Cut.nearby(samples, env.bodies, reach);
    if (first && Attack.drivesIn(swing, weapon)) samples = Cut.fromSkin(samples, near.map((v) => v.rigid), reach);
    const before = samples.length - stroke.length - after;
    if (before) near = Cut.nearby(samples, env.bodies, reach);
    const targets = [];
    for (const v of near) {
      const t = env.target(v); // (as it is drawn now)
      if (t) targets.push(t);
    }
    if (!targets.length) return null;
    const mid = (s) => [0, 1, 2].map((k) => (s.base[k] + s.tip[k]) / 2);
    const a = mid(samples[0]), b = mid(samples[1]);
    const travel = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    // where its blow sounds if it lands: the weapon's head (its last zone's
    // middle) at the first contact sample; as loud as its charge and head
    const hd = Cut.head(weapon, voxelMm), k = hd ? (hd.from + hd.to) / 2 : 1, s0 = samples[0];
    const at = [0, 1, 2].map((j) => s0.base[j] + (s0.tip[j] - s0.base[j]) * k);
    const charge = Attack.charge(swing, now);
    const blunt = !!hd && hd.contact === "blunt";
    // the stroke's samples run from the contact to the end of the active
    // stage (already shortened by the charge); added ones take as long each
    const per = (1 - u) / (stroke.length - 1);
    const uAt = u - before * per, uEnd = 1 + after * per;
    const spanMs = Math.max(1, (1 - u) * swing.active * (samples.length - 1) / (stroke.length - 1));
    // (the grip's attack: `heavy-2h`, `light-1h`, or the plain kind)
    const line = Cut.request(f.id, swing.weapon, swing.attack || swing.kind, swing.variant, speedToward(f, near[0].centre),
      Attack.charge(swing, now), spanMs, samples, targets);
    return { line, targets, samples, travel, at, charge, blunt, uAt, uEnd };
  }

  // --- Beginning a swing ---
  // The swing fighter `f` begins at `now` with `held` (Weapons.swingFor's
  // row for `kind`; holding nothing, the bare fist's) in `variant`, `charging`
  // ({ chargeMs, quicken }: its button down, Attack.start's hold), or null
  // when it cannot (nothing to swing, crumpled, or the hand it needs does
  // not grasp: Attack.canSwing by `f.grasp`). Aimed by `aim`: the player's
  // view (main.js's aimState(), passed through unchanged), or, with
  // `aim.height` (m above its feet, at `aim.feet` world), at that height
  // as overhead aims at a hovered part (Overhead.beginSwing, swingPitch).
  function begin(f, held, kind, variant, now, charging, aim, rig) {
    const { Attack, Overhead } = window;
    if (!held || f.crumpled || !Attack.canSwing(held.row, kind, f.grasp, held.hand, held.grip)) return null;
    const feet = aim && Number.isFinite(aim.feet) ? aim.feet : 0;
    const state = aim && Number.isFinite(aim.height) ? { over: true, hover: { centre: [0, feet + aim.height, 0] }, feet } : aim;
    return Overhead.beginSwing(held, kind, variant, now, charging, state, rig, f.grasp);
  }
  // What Attack.step takes for a fighter swung by an `order` ({ kind,
  // holdUntil (ms: its button let go then; at or before the press, a
  // click), height }; null: none) at `now`, in place of the player's keys:
  // the kind pressed once (the order is marked `pressed`), its button down
  // until `holdUntil`, never cancelled, and no pitch or feet height to
  // follow (`pitch`, `height` undefined: the swing keeps the aim it began
  // with; `order.height` is that aim, Bout.begin's).
  function input(order, now) {
    const pressed = order && !order.pressed ? order.kind : null;
    if (pressed) order.pressed = true;
    return {
      pressed, down: (kind) => !!order && kind === order.kind && now < order.holdUntil, cancel: false, pitch: undefined, height: undefined,
    };
  }
  // The height (m above `feet`, world) a fighter aims at its foe: the
  // middle of its chest while it stands (halfway from the waist joint to
  // the neck's: `chest`, world y), else the highest point of its body
  // (`top`, world y).
  const aimHeight = (standing, chest, top, feet) => (standing ? chest : top) - feet;

  // --- Replies, by their owner ---
  // A strike awaiting the server's reply is queued (Cut.sent) as a tag
  // { owner, id }: the fighter's body and its swing's number (each
  // fighter numbers its own swings, so the id alone is not enough). The
  // clone's test strike (K, L, H, sent for no fighter) is `testTag()`:
  // { owner: 0, id: Mortal.TEST }.
  const tag = (f) => ({ owner: f.id, id: f.swing.id });
  const testTag = () => ({ owner: 0, id: window.Mortal.TEST });
  const isTest = (t) => !!t && t.owner === 0 && t.id === window.Mortal.TEST;
  // The key a tag's leftovers are kept by (its stains, its hinge snapshot).
  const key = (t) => `${t.owner}:${t.id}`;
  // The fighter (of `fighters`) a reply's tag belongs to, or null.
  const ownerOf = (fighters, t) => (t ? fighters.find((f) => f.id === t.owner) || null : null);
  // Fighter `f`'s cut a reply tagged `t` applies to, or null when it is
  // another's, or that swing's cut is over (or there was none).
  const cutFor = (f, t) => (t && f && t.owner === f.id && f.cut && f.cut.pending && f.cut.swing.id === t.id ? f.cut : null);
  // The running cuts of `fighters` (each fighter's, when it has one).
  const cuts = (fighters) => fighters.map((f) => f.cut).filter(Boolean);

  // A `struck` reply (`reply`: Net's decoded { stoppedPm, pieces, … }) for
  // tag `t`, at `now`: its owner's cut, if still awaiting it, is answered
  // (its freed pieces leave with its reveal; it can finish soon after) and
  // that owner's swing, if it is the cut's, is stopped where the server
  // says and paused `pauseMs`. Returns the cut, or null (none of these: its
  // pieces should go now). Only the owner's records change.
  function answer(fighters, t, reply, now, pauseMs) {
    const f = ownerOf(fighters, t), c = cutFor(f, t);
    if (!c) return null;
    c.pending = false;
    window.Cut.free(c.q, reply.pieces);
    c.replyAt = now; // (Cut.finishAt)
    if (reply.stoppedPm >= 0 && f.swing === c.swing) {
      // stopped where the server says (per mille of the sent path's time,
      // contact to the end of the active stage), or where the blade is if
      // it has gone further; past the active stage it is not stopped
      const ph = window.Attack.phase(f.swing, now);
      if (ph.stage === "windup" || ph.stage === "active") {
        f.swing.stoppedAt = window.Cut.stopAt(c.uAt, reply.stoppedPm, ph.stage === "active" ? ph.u : 0, c.uEnd);
        f.swing.pause = { from: now, until: now + pauseMs };
      }
    }
    return c;
  }
  // A strike's refusal for tag `t`: its owner's cut awaits no reply (it
  // finishes as usual). Returns the cut, or null.
  function refuse(fighters, t) {
    const c = cutFor(ownerOf(fighters, t), t);
    if (c) c.pending = false;
    return c;
  }
  // How the refusal `message` of the strike tagged `t` is told, the page
  // being body `me`'s: "test" (the clone's test strike: the console),
  // "quiet" (the console only: another fighter's, or `me`'s own sent
  // before it heard it could not strike, Mortal.quietRefusal) or "shown"
  // (the panel; also an error that answers no strike, `t` null).
  function refusal(t, message, me) {
    if (!t) return "shown";
    if (isTest(t)) return "test";
    if (t.owner !== me) return "quiet";
    return window.Mortal.quietRefusal(message) ? "quiet" : "shown";
  }
  // The socket closed: nothing sent will be answered.
  function closed(replies, fighters) {
    window.Cut.forget(replies);
    for (const f of fighters) if (f.cut) f.cut.pending = false;
  }

  // --- Held results, by the struck body ---
  // What a strike did to a body waits for its cut's reveal (the blade
  // passing): `caps` its latest caps line, by body; `eyes` the latest
  // `eyes` frame's rows held back (Sight.onEyes), by body; `wounds` and
  // `breaks` the latest whole-arena frames, shown when the last cut ends
  // (or WHOLE_WAIT_MS after the first of them was held: `wholeAt`);
  // `early` the changes of pieces whose `pieces` record has not come yet,
  // by piece id (keepEarly: which cut they wait for depends on the body the
  // piece came from).
  const held = () => ({ caps: new Map(), eyes: new Map(), wounds: null, breaks: null, wholeAt: null, early: new Map() });
  // Whether cut `c` strikes `body`: the body its fighter fights (from the
  // swing's start, before anything is sent), or one its strike named.
  const strikes = (c, body) => c.other === body || c.targets.has(body);
  // The running cut (of `cuts`) that holds body `body`'s changes, or null.
  // A body (the player, the clone) is held by a cut that strikes it; a
  // piece by a cut that named it, or, when it is new (not moving yet:
  // `origin` the body it came from; null for a piece already moving), by a
  // cut that strikes the body it came from. A piece whose origin is not
  // known yet (undefined: no record) is held by none here: its changes wait
  // for its record (keepEarly, routeEarly).
  function holderOf(cuts, body, origin) {
    const loose = window.Pieces.FIRST_LOOSE;
    if (body < loose) return cuts.find((c) => strikes(c, body)) || null;
    const named = cuts.find((c) => c.targets.has(body));
    if (named || origin === null || origin === undefined) return named || null;
    return cuts.find((c) => strikes(c, origin)) || null;
  }
  // Whether piece `id`'s changes wait for its record: it has none yet
  // (`known` false) while a cut runs (with none running they are applied
  // at once, as before), or changes of it are already kept in `h` (the
  // held record, optional): later ones join them, so none is applied
  // before an older one.
  const waitsForRecord = (cuts, id, known, h) => id >= window.Pieces.FIRST_LOOSE && !known && (cuts.length > 0 || (!!h && h.early.has(id)));
  // Piece `id`'s changes kept until its record comes (added to any kept).
  function keepEarly(h, id, changes) {
    const list = h.early.get(id);
    if (list) list.push(...changes);
    else h.early.set(id, changes.slice());
  }
  // Piece `id`'s record has come (its body of origin `origin`; null if it
  // is already moving): its kept changes and the running cut that holds
  // them (holderOf), or cut null when none does (they apply at once); null
  // when none were kept. They are then forgotten.
  function routeEarly(h, cuts, id, origin) {
    const changes = h.early.get(id);
    if (!changes) return null;
    h.early.delete(id);
    return { changes, cut: holderOf(cuts, id, origin) };
  }
  // Every kept piece change is forgotten (the socket closed, R, a body's
  // snapshot: what follows replaces them).
  const dropEarly = (h) => { h.early.clear(); };
  // Piece `id`'s kept changes are forgotten (its set is freed: it was
  // removed, or its record never came).
  const forgetEarly = (h, id) => { h.early.delete(id); };
  // Whether a running cut holds `body` (holderOf; `h` the held record, as
  // the rest take it).
  const holding = (h, cuts, body, origin) => holderOf(cuts, body, origin) !== null;
  // The bodies (not pieces) the running cuts strike: whose eyes and hands wait.
  function heldBodies(cuts) {
    const loose = window.Pieces.FIRST_LOOSE, out = new Set();
    for (const c of cuts) {
      if (c.other !== undefined && c.other !== null) out.add(c.other);
      for (const b of c.targets) if (b < loose) out.add(b);
    }
    return out;
  }
  // Whether no cut runs (the whole-arena frames are shown only then). Two
  // fighters' cuts that keep overlapping would hold them from one swing to
  // the next, so a held frame is also shown once it has waited
  // WHOLE_WAIT_MS (staleWhole).
  const lastCut = (cuts) => cuts.length === 0;
  const WHOLE_WAIT_MS = 1000;
  // A whole-arena frame (`kind` "wounds" or "breaks") held at `now` (ms);
  // a later one replaces it, its wait counted from the first held.
  function holdWhole(h, kind, frame, now) {
    h[kind] = frame;
    if (h.wholeAt === null) h.wholeAt = now;
  }
  // The held whole-arena frames, taken to be shown at `now` if they have
  // waited WHOLE_WAIT_MS though a cut still runs: { wounds, breaks } (each
  // null when none), or null when not yet.
  function staleWhole(h, now) {
    if (h.wholeAt === null || now - h.wholeAt < WHOLE_WAIT_MS) return null;
    const out = { wounds: h.wounds, breaks: h.breaks };
    h.wounds = h.breaks = h.wholeAt = null;
    return out;
  }
  // Body `body`'s caps line, kept for its cut's reveal (a later one replaces it).
  const keepCaps = (h, body, entry) => { h.caps.set(body, entry); };
  // Body `body`'s kept caps line, given back once (undefined: none kept).
  function takeCaps(h, body) {
    const e = h.caps.get(body);
    h.caps.delete(body);
    return e;
  }
  // Cut `done` is over (`cuts` those still running): what waited for it
  // and no running cut still holds, taken from `h` to be shown now:
  // { caps: [[body, entry]…], eyes (Map body → row, for Sight.release),
  // wounds, breaks (null unless no cut runs now) }.
  function release(h, cuts, done) {
    const still = heldBodies(cuts), out = { caps: [], eyes: new Map(), wounds: null, breaks: null };
    for (const body of heldBodies([done])) {
      if (still.has(body)) continue;
      const e = takeCaps(h, body);
      if (e !== undefined) out.caps.push([body, e]);
      if (h.eyes.has(body)) { out.eyes.set(body, h.eyes.get(body)); h.eyes.delete(body); }
    }
    if (lastCut(cuts)) {
      out.wounds = h.wounds;
      out.breaks = h.breaks;
      h.wounds = h.breaks = h.wholeAt = null;
    }
    return out;
  }
  // Body `body` is made anew (its snapshot, or the socket closed: its
  // caps follow): its kept caps and eye row are forgotten. Returns { still
  // (the bodies a running cut still strikes, but `body`: whose hands keep
  // waiting, revealHolds), wounds (the held wounds frame, taken, when no
  // other body is still struck; else null: they wait for that cut) }.
  function clearBody(h, cuts, body) {
    takeCaps(h, body);
    h.eyes.delete(body);
    const still = heldBodies(cuts);
    still.delete(body);
    let wounds = null;
    if (!still.size) {
      wounds = h.wounds;
      h.wounds = null;
      if (!h.breaks) h.wholeAt = null;
    }
    return { still, wounds };
  }
  // The holds gate `g` (Clone.holdsGate) once a cut is over: what waited is
  // shown but for the hands of the bodies a running cut still strikes
  // (`still`, heldBodies), which keep waiting. Returns the gate.
  function revealHolds(g, still) {
    if (g.waiting && still.size) return window.Clone.holdsArrive(g, g.waiting, true, still);
    return window.Clone.holdsReveal(g);
  }

  return {
    fighter, placed, speedToward, strikeLine, begin, input, aimHeight,
    tag, testTag, isTest, key, ownerOf, cutFor, cuts, answer, refuse, refusal, closed,
    held, strikes, holderOf, holding, heldBodies, lastCut, keepCaps, takeCaps, release, revealHolds,
    waitsForRecord, keepEarly, routeEarly, dropEarly, forgetEarly, WHOLE_WAIT_MS, holdWhole, staleWhole, clearBody,
  };
})();
