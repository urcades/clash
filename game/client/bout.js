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
  // `give`: its weapon arm's give after a clash (showClash's { dir, since,
  // share }), null when none.
  function fighter(id, other) {
    return {
      id, other, swing: null, early: null, seq: 0, cut: null, order: null, heard: false, give: null,
      rec: null, pose: null, root: null, angles: null, bones: null,
      grasp: { left: true, right: true }, crumpled: false, locked: false,
      velocity: [0, 0, 0], position: [0, 0, 0], paints: false,
    };
  }

  // The placed bodies (`all`, entries with an `id`) fighter `f` may hit:
  // every body but its own, the pieces whose kind (`kindOf(id)`) is 1 and
  // the corpses (kind 0, Pieces.BODY: a body laid down when its fighter
  // came back, so a corpse takes rounds and blades to the end, Ed); items
  // cannot be struck.
  function placed(all, f, kindOf) {
    const loose = window.Pieces.FIRST_LOOSE;
    return all.filter((v) => (v.id < loose ? v.id !== f.id : kindOf(v.id) === 1 || kindOf(v.id) === window.Pieces.BODY));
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
  // thrustCos, pathSamples, foe?, meet? (solid bodies, slice 3: the meet.*
  // knobs; given, the weapon's grip finds bodies too), arm? ({ blade, reach
  // }: the forearm as it is now, main.js's armNear; the bodies near it too) }; `foe` (optional) = { body (the other
  // fighter's placed body), solids (its held weapons, Bout.solids), state
  // (weaponState's) }: a path meeting its solids names it even out of
  // reach, and its state is the line's weapons tail (Cut.request: none
  // while it is carried); `winds` (optional, stage 3C) = (body id) → its
  // wind as a strike line says it (Wind.claim: null fresh), asked for the
  // striker and each posed target, the line's wind tail (Cut.request: none
  // while everyone is fresh); `holds` (optional, stage 3D-1: Net's) =
  // what is held: when the striker holds two different items
  // (Weapons.pair), or throws a bare punch while its other hand holds
  // something, the line names the swing's hand (Cut.request's `hand`,
  // call 1); otherwise, or without `holds`, it names none. Returns { line, targets, samples, travel (the
  // blade's direction at the contact), at (where its blow sounds: the
  // weapon's head at the first sample), charge, blunt, uAt, uEnd (u where
  // the sent path starts and ends), spanMs (the time the line says its
  // samples cover, before the wire's rounding) }, or null when nothing it
  // may strike is in reach. Cut.request's throw is not caught. Sends and changes nothing.
  function strikeLine(f, env, now, weapon, u, first) {
    const { Attack, Cut, Weapons } = window;
    const swing = f.swing, rig = env.rig, voxelMm = env.voxelMm;
    const reach = Cut.reach(weapon, voxelMm, Attack.drivesIn(swing, weapon));
    const stroke = Attack.path(rig, f.root, f.angles, weapon, swing, u, env.pathSamples);
    let samples = Attack.carryThrough(stroke, weapon, Weapons.style(weapon) === "fists" ? Attack.endTravel(rig, f.root, f.angles, weapon, swing) : null);
    Cut.markThrust(samples, reach, env.thrustCos, voxelMm); // (a point thrusts only where it travels along its axis)
    const after = samples.length - stroke.length;
    // (solid bodies, slice 3: whatever meets first) with `env.meet` (the
    // meet.* knobs, Cut.whole's), its grip and the forearm behind it name
    // the bodies they come near too
    const wh = env.meet ? Cut.whole(weapon, env.meet) : null;
    const whReach = wh ? Cut.reach(wh.row, voxelMm, Attack.drivesIn(swing, weapon)) : null;
    const whLen = Number(weapon.length_mm ?? weapon.blade_mm) || 0;
    const nearOf = (ss) => {
      const out = wh ? Cut.nearby(ss.map((s) => Cut.wholeBlade(s, whLen, wh.backMm)), env.bodies, whReach) : Cut.nearby(ss, env.bodies, reach);
      // (and the bodies near the forearm as it is now, `env.arm`)
      if (env.arm) for (const v of Cut.nearby([env.arm.blade], env.bodies, env.arm.reach)) if (!out.includes(v) && out.length < Cut.MAX_TARGETS) out.push(v);
      return out;
    };
    let near = nearOf(samples);
    if (first && Attack.drivesIn(swing, weapon)) samples = Cut.fromSkin(samples, near.map((v) => v.rigid), reach);
    const before = samples.length - stroke.length - after;
    if (before) near = nearOf(samples);
    // (the force model, slice 5: a live weapon's path is cut where it
    // meets a wall or the floor, Live.cutAtWalls: the swing stops there,
    // and nothing past the stop is sent to be judged)
    const walls = window.Live && window.Live.meetsWalls(weapon) ? window.Live.cutAtWalls(samples) : null; // (fix 8: a fist's too)
    if (walls && walls.cut) {
      samples = walls.samples;
      near = nearOf(samples);
    }
    // the other fighter is struck whenever its weapon is met on the path,
    // its body in reach or not: the server places its weapon from its pose
    const foe = env.foe;
    if (foe && foe.body && !near.includes(foe.body) && near.length < Cut.MAX_TARGETS && pathMeets(samples, foe.solids, weapon)) near.push(foe.body);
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
    const uAt = u - before * per, uEnd = walls && walls.cut ? uAt + (samples.length - 1) * per : 1 + after * per;
    const spanMs = Math.max(1, (1 - u) * swing.active * (samples.length - 1) / (stroke.length - 1));
    // (what the other fighter's weapon is doing, when it is struck posed:
    // the tail, sent only when it swings)
    const weapons = foe && foe.body && foe.state !== undefined ? [{ body: foe.body.id, state: foe.state }] : undefined;
    // (how winded the striker and the posed bodies it strikes are)
    const winds = env.winds ? { attacker: env.winds(f.id), bodies: targets.filter((t) => t.pose).map((t) => [t.body, env.winds(t.body)]) } : undefined;
    // (the grip's attack: `heavy-2h`, `light-1h`, or the plain kind)
    // (the striking hand, when what is held leaves it in doubt)
    const hand = strikeHand(f, env.holds);
    const line = Cut.request(f.id, swing.weapon, swing.attack || swing.kind, swing.variant, speedToward(f, near[0].centre),
      Attack.charge(swing, now), spanMs, samples, targets, weapons, winds, hand);
    return { line, targets, samples, travel, at, charge, blunt, uAt, uEnd, spanMs };
  }

  // The hand fighter `f`'s swing names on its strike line given `holds`
  // (Net's; undefined: not told): its swing's hand when `f` holds two
  // different items, or punches bare (the bare fist's row) with an empty
  // hand while its other hand holds something; else null (the line names
  // no hand).
  function strikeHand(f, holds) {
    const { Weapons } = window, swing = f && f.swing;
    if (!holds || !swing) return null;
    const hand = swing.hand === "left" ? "left" : "right";
    if (Weapons.pair(holds, f.id)) return hand;
    const other = hand === "left" ? "right" : "left";
    if (swing.weapon === Weapons.BARE && !Weapons.heldIn(holds, f.id, hand) && Weapons.heldIn(holds, f.id, other)) return hand;
    return null;
  }

  // --- Held weapons as solids (the server's wield::solids, clash::meeting) ---
  // What body `id` holds in `holds` (Net's), as `solids` takes it: [{ row
  // (the shape row of its grip, Weapons.swingFor's), hand ("left" or
  // "right"; a two-handed hold the right), grip (1 or 2) }]; the gloves
  // once per hand that wears them, in grip 1; [] holding nothing (or rows
  // `arms` lacks). One entry per Weapons.items entry (each held item once,
  // left first: two items are two solids). As the server's wield::held_by
  // reads it.
  function wielded(arms, holds, id) {
    const { Weapons } = window, out = [];
    for (const e of Weapons.items(holds, id, arms)) {
      const h = Weapons.swingFor(arms, holds, id, "light", e.hand);
      if (h && !h.bare && h.row) out.push({ row: h.row, hand: e.hand, grip: e.grip, weapon: e.weapon }); // (weapon: the item's row name, for its sound)
    }
    return out;
  }
  // The hand that holds body `id`'s weapon in `holds` ("left" or "right";
  // a weapon in two hands, or the gloves, the right; null holding
  // nothing): where a clash on it sounds when the blow has no point of its
  // own. With `solid` (the met solid's index in `wielded`'s list, as
  // weaponTouch answers it), the hand that holds that one.
  function weaponHand(arms, holds, id, solid) {
    const w = wielded(arms, holds, id);
    if (Number.isInteger(solid) && w[solid]) return w[solid].hand;
    return w.length ? (w.some((h) => h.hand === "right") ? "right" : w[0].hand) : null;
  }
  // The hand a parried swing `swing` (the last one fighter `id` began; null:
  // none known) was made in, for the side it is thrown wide to (3D-1): its
  // own hand when the body holds two items or it punched one-armed beside
  // one; else the weapon hand (weaponHand), as before.
  function parriedHand(arms, holds, id, swing) {
    if (swing && (window.Weapons.pair(holds, id) || swing.oneArm)) return swing.hand;
    return weaponHand(arms, holds, id);
  }
  // A weapon row's zones as a solid has them: [{ from, to (fractions of
  // base→tip, by the last zone's end), half (half thickness, m) }]; [] for
  // a row with no length.
  function solidZones(row) {
    const zones = window.Weapons.zones(row), len = Math.max(0, ...zones.map((z) => Number(z.to_mm) || 0));
    if (!(len > 0)) return [];
    return zones.map((z) => ({ from: z.from_mm / len, to: z.to_mm / len, half: Math.max(0, Number(z.half_thickness_mm) || 0) / 1000 }));
  }
  // The held weapons of the other fighter `f` as solids, in world metres:
  // [{ base, tip (Attack.blade's, posed by bone matrices `bones`; f.bones
  // when not given), zones (solidZones), hands (on it: its grip; a glove
  // 1) }], one per entry of `weapons` (wielded's); none when unarmed or
  // not posed. The handle between the palm and the base is not part of a
  // solid: fingers on the grip stay the body's. A shield's (a row with a
  // plate, stage 3D-3) also has its `plate` (Attack.plate's: { corners,
  // half }), which is all of it that is met (`meets`).
  function solids(f, rig, bones, weapons) {
    const { Attack } = window, b = bones || (f && f.bones);
    if (!b || !rig || !weapons || !weapons.length) return [];
    return weapons.map((w) => {
      const fists = Attack.style(w.row) === "fists", { base, tip } = Attack.blade(rig, b, w.row, w.hand);
      const s = { base, tip, zones: solidZones(w.row), hands: fists ? 1 : w.grip };
      const plate = Attack.plate(rig, b, w.row, w.hand);
      if (plate) s.plate = plate;
      return s;
    });
  }

  // Body `id`'s stowed item (3D-4: `stowed`, Net's body → { item, weapon },
  // as the server has it: not the shown copy of a move) as a solid where
  // it rests on the body posed by `bones` (Attack.stowSolid: the server's
  // rule), hands 0 (none on it), or null when nothing is stowed.
  function stowedSolid(rig, bones, arms, stowed, id) {
    const s = stowed && stowed.get(id), row = s && arms && arms.weapons ? arms.weapons[s.weapon] : null;
    // (a cut shield: what is left of it)
    const left = row && row.plate ? window.Weapons.wornRow(arms, s.item, s.weapon, row) : row;
    return left && rig && bones ? window.Attack.stowSolid(rig, bones, left, solidZones(left)) : null;
  }

  // The closest points of segments p0–p1 and q0–q1: [s, t, squared distance].
  function closest(p0, p1, q0, q1) {
    const d1 = [0, 1, 2].map((k) => p1[k] - p0[k]), d2 = [0, 1, 2].map((k) => q1[k] - q0[k]), r = [0, 1, 2].map((k) => p0[k] - q0[k]);
    const dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
    const a = dot(d1, d1), e = dot(d2, d2), ff = dot(d2, r), cl = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
    let s, t;
    if (a <= 1e-18 && e <= 1e-18) { s = t = 0; }
    else if (a <= 1e-18) { s = 0; t = cl(ff / e); }
    else {
      const c = dot(d1, r);
      if (e <= 1e-18) { t = 0; s = cl(-c / a); }
      else {
        const b = dot(d1, d2), den = a * e - b * b;
        s = den > 1e-18 ? cl((b * ff - c * e) / den) : 0;
        t = (b * s + ff) / e;
        if (t < 0) { t = 0; s = cl(-c / a); } else if (t > 1) { t = 1; s = cl((b - c) / a); }
      }
    }
    const x = [0, 1, 2].map((k) => p0[k] + d1[k] * s - q0[k] - d2[k] * t);
    return [s, t, dot(x, x)];
  }
  const lerp3 = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  // The least distance (metres) from segment p0–p1 to the flat convex
  // polygon `corners` (a plate's middle plane, world): with `n` its unit
  // normal and d0, d1 the ends' signed distances from its plane, 0 when
  // they differ in sign (or one is 0) and the crossing is inside it; else
  // the least of |d| for each end whose foot is inside it and the
  // segment's distance to each edge (`closest`).
  function plateGap(p0, p1, corners) {
    const k = corners.length, n = [0, 0, 0];
    for (let i = 0; i < k; i++) {
      const a = corners[i], b = corners[(i + 1) % k];
      n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const ln = Math.hypot(n[0], n[1], n[2]);
    if (!(ln > 0)) return Infinity;
    n[0] /= ln; n[1] /= ln; n[2] /= ln;
    const c = corners[0], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const d0 = dot([p0[0] - c[0], p0[1] - c[1], p0[2] - c[2]], n), d1 = dot([p1[0] - c[0], p1[1] - c[1], p1[2] - c[2]], n);
    // (inside: on the inner side of every edge, about the normal)
    const inside = (p) => {
      for (let i = 0; i < k; i++) {
        const a = corners[i], b = corners[(i + 1) % k], e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], q = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
        if (dot([e[1] * q[2] - e[2] * q[1], e[2] * q[0] - e[0] * q[2], e[0] * q[1] - e[1] * q[0]], n) < 0) return false;
      }
      return true;
    };
    if ((d0 <= 0 && d1 >= 0) || (d0 >= 0 && d1 <= 0)) {
      const t = d0 === d1 ? 0 : d0 / (d0 - d1);
      if (inside(lerp3(p0, p1, t))) return 0;
    }
    let least = Infinity;
    if (inside([p0[0] - n[0] * d0, p0[1] - n[1] * d0, p0[2] - n[2] * d0])) least = Math.abs(d0);
    if (inside([p1[0] - n[0] * d1, p1[1] - n[1] * d1, p1[2] - n[2] * d1])) least = Math.min(least, Math.abs(d1));
    for (let i = 0; i < k; i++) least = Math.min(least, Math.sqrt(closest(p0, p1, corners[i], corners[(i + 1) % k])[2]));
    return least;
  }
  // Whether blade `blade` (zones `zb`) and solid `s` touch, both inflated by
  // their zones' half thicknesses: where along the solid (0..1), or −1. A
  // solid with a plate is met as the plate only (`plateGap`, inflated by
  // its half thickness), along 0.
  function meets(blade, zb, s) {
    if (s.plate) {
      for (const za of zb) {
        const pa = lerp3(blade.base, blade.tip, za.from), pb = lerp3(blade.base, blade.tip, za.to);
        if (plateGap(pa, pb, s.plate.corners) <= za.half + s.plate.half) return 0;
      }
      return -1;
    }
    let best = -1, deep = -Infinity;
    for (const za of zb) {
      const pa = lerp3(blade.base, blade.tip, za.from), pb = lerp3(blade.base, blade.tip, za.to);
      for (const zs of s.zones) {
        const qa = lerp3(s.base, s.tip, zs.from), qb = lerp3(s.base, s.tip, zs.to);
        const [, t, d2] = closest(pa, pb, qa, qb), depth = za.half + zs.half - Math.sqrt(d2);
        if (depth >= 0 && depth > deep) { deep = depth; best = zs.from + (zs.to - zs.from) * t; }
      }
    }
    return best;
  }
  // Where between last frame's blade `prev` (null: none) and this frame's
  // `blade` the attacking weapon (row `weapon`: its zones' thickness, as
  // the server inflates the sent path) first meets any of `solids`: { u
  // (fraction 0..1] of the way; 1 with `prev` null), along (where along
  // that solid, 0 base .. 1 tip), solid (its index) }, or null when it
  // meets none. Checked in steps no longer than the two thinnest half
  // thicknesses together (at least 1 mm), as clash::meeting does, so a thin
  // blade cannot pass through a thin weapon unseen (a plate's: its own).
  const MAX_FINE = 4096;
  function weaponTouch(prev, blade, solidList, weapon) {
    if (!blade || !solidList || !solidList.length || !weapon) return null;
    const zb = solidZones(weapon);
    if (!zb.length) return null;
    // (Rust core, slice 4: in the core when it has loaded, crates/core/src/contact.rs, line for line this)
    const Core = window.Core;
    if (Core && Core.ready) {
      const r = Core.weaponTouch(prev, blade, solidList, zb);
      return r ? { u: r[0], along: r[1], solid: r[2] } : null;
    }
    const met = (s) => s.plate || s.zones.length;
    const first = (b) => {
      for (let i = 0; i < solidList.length; i++) {
        if (!met(solidList[i])) continue;
        const along = meets(b, zb, solidList[i]);
        if (along >= 0) return { along, solid: i };
      }
      return null;
    };
    if (!prev) {
      const m = first(blade);
      return m ? { u: 1, ...m } : null;
    }
    const thin = (zs) => Math.min(...zs.map((z) => z.half));
    const others = solidList.filter(met);
    if (!others.length) return null;
    // (a plate's own half thickness)
    const step = Math.max(0.001, thin(zb) + Math.min(...others.map((s) => (s.plate ? s.plate.half : thin(s.zones)))));
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const n = Math.min(MAX_FINE, Math.max(1, Math.ceil(Math.max(dist(prev.base, blade.base), dist(prev.tip, blade.tip)) / step)));
    for (let i = 1; i <= n; i++) {
      const u = i / n, m = first({ base: lerp3(prev.base, blade.base, u), tip: lerp3(prev.tip, blade.tip, u) });
      if (m) return { u, ...m };
    }
    return null;
  }
  // What the other fighter `f`'s weapon is doing at `now`, for the strike
  // line's tail (Cut.request): { attack (its swing's wire name), chargePm
  // (Attack.charge in thousandths) } while its swing is in its windup, its
  // hold or its active stage and not stopped (`stoppedAt`: by flesh, and
  // from 3B-1 Task 4 by a clash, ruling R2); else "C", carried (no swing,
  // a stopped swing, or one recovering or done). With `holds` (Net's,
  // stage 3D-1 call 2) saying `f` holds two different items
  // (Weapons.pair), a swing's state also names its hand: { hand, attack,
  // chargePm } (Cut.request writes it as an `H` entry). With `travel`
  // (stage 3D-2 call 7: the swinging item's, Bout.swingTravel's { base,
  // tip } in mm/s), in the active stage it is { hand, attack, chargePm,
  // travel } (a `V` entry), the hand always named: the swing's, the right
  // for a weapon in two hands; in the windup and the hold, and with no
  // travel, as above.
  function weaponState(f, now, holds, travel) {
    const { Attack, Weapons } = window, swing = f && f.swing;
    if (!swing || (swing.stoppedAt !== null && swing.stoppedAt !== undefined)) return "C";
    const stage = Attack.phase(swing, now).stage;
    if (stage !== "windup" && stage !== "hold" && stage !== "active") return "C";
    const pm = Math.round(Attack.charge(swing, now) * 1000);
    const state = { attack: swing.attack || swing.kind, chargePm: Math.min(1000, Math.max(0, pm)) };
    if (stage === "active" && travel) return { hand: swing.grip >= 2 || swing.hand !== "left" ? "right" : "left", ...state, travel };
    return holds && Weapons.pair(holds, f.id) ? { hand: swing.hand === "left" ? "left" : "right", ...state } : state;
  }

  // --- A held weapon's travel (stage 3D-2, call 7) ---
  // The most a solid's end is taken to travel, mm/s, each way (a pose that
  // jumps, a stance or R, is not a swing that fast).
  const MAX_TRAVEL_MM_S = 60000;
  // The longest gap between two frames that still gives a travel, ms: over
  // it (a pause, a tab switch) the earlier pose is stale and its velocity
  // would be wrong for a frame.
  const MAX_GAP_MS = 100;
  // The velocity of one solid's two ends (Bout.solids', world metres)
  // between two frames `dtMs` apart: { base, tip }, world mm/s, whole, each
  // held to ±MAX_TRAVEL_MM_S; null when `dtMs` is not positive or over
  // MAX_GAP_MS, either solid is missing, or a position is not finite.
  function travel(before, after, dtMs) {
    if (!before || !after || !(dtMs > 0) || dtMs > MAX_GAP_MS) return null;
    for (const s of [before, after]) for (const end of [s.base, s.tip]) if (!end || ![0, 1, 2].every((k) => Number.isFinite(end[k]))) return null;
    const v = (a, b) => [0, 1, 2].map((k) => {
      const x = Math.round(((b[k] - a[k]) * 1e6) / dtMs);
      return x === 0 ? 0 : Math.max(-MAX_TRAVEL_MM_S, Math.min(MAX_TRAVEL_MM_S, x));
    });
    return { base: v(before.base, after.base), tip: v(before.tip, after.tip) };
  }
  // One body's held solids followed from frame to frame (track's state).
  const tracker = () => ({ solids: null, t: null, travels: [] });
  // Body's held solids this frame (`solids`, Bout.solids', at `tMs`): each
  // one's travel since the last frame tracked (travel), one per solid;
  // null for each on the first frame, after a frame with another count of
  // solids (what is held changed) or with none (not posed). Asked again at
  // the same `tMs`, the same answer, nothing moved on.
  function track(state, solidList, tMs) {
    if (state.t === tMs && state.solids) return state.travels;
    const list = solidList || [], was = state.solids, dt = state.t === null ? 0 : tMs - state.t;
    state.travels = list.map((s, i) => (was && was.length === list.length ? travel(was[i], s, dt) : null));
    state.solids = list.map((s) => ({ base: s.base.slice(), tip: s.tip.slice() }));
    state.t = tMs;
    return state.travels;
  }
  // Of `travels` (track's, one per Bout.wielded entry of body `f.id` in
  // `holds`), the travel of the item `f`'s swing swings: one in two hands,
  // else its hand's (each glove its own); null when it swings nothing held
  // (a bare punch), has no swing, or that travel is not known.
  function swingTravel(arms, holds, f, travels) {
    const swing = f && f.swing;
    if (!swing || !travels) return null;
    const w = wielded(arms, holds, f.id);
    let i = w.findIndex((e) => e.grip >= 2);
    if (i < 0) i = w.findIndex((e) => e.hand === (swing.hand === "left" ? "left" : "right"));
    return i >= 0 && travels[i] ? travels[i] : null;
  }

  // --- The contact test, frame by frame (main.js's cutFrame) ---
  // Where between last frame's blade `prev` (null: none, this is the active
  // stage's first frame) and this frame's `blade` the weapon first touches
  // any of `bodies` (the placed bodies it may hit, Bout.placed), as a
  // fraction (0..1] of the way (Cut.firstTouch); −1 when it touches none.
  // With `solids` (the other fighter's held weapons, Bout.solids) and
  // `weapon` (the attacking row), the earlier of that and the first meeting
  // with one of them (weaponTouch).
  // (deeper cuts, slice 7b) With `arc` (x → the strike's samples sent from
  // that fraction of the way, Attack.path's: the line strikeLine would
  // send), a weapon met only on the straight sweep between the frames is
  // met only if the sent path meets it too (weaponOn): the server judges
  // the sent path, and a fast curved swing's chord can cross a weapon its
  // arc passes by.
  function firstTouch(prev, blade, bodies, reach, solidList, weapon, arc) {
    let g0 = window.Cut.firstTouchAny(prev, blade, bodies, reach);
    const w = weaponOn(prev, blade, solidList, weapon, arc);
    if (w && (g0 < 0 || w.u < g0)) g0 = w.u;
    return g0;
  }
  // The active stage ended between two frames: where (u) on its last
  // stretch, from `prev` (at `prevU`) to `end` (the blade at u 1), it first
  // touches any of `bodies` (Cut.lastStretch); −1 when none. With `solids`
  // and `weapon`, the earlier of that and its first meeting with a held
  // weapon (for every reach, the sword's too).
  // (`arc` as firstTouch's, x a fraction of the last stretch)
  function lastTouch(prev, prevU, end, bodies, reach, solidList, weapon, arc) {
    const { Cut } = window;
    let u = Cut.lastStretch(prev, prevU, end, Cut.nearby([prev, end], bodies, reach, Infinity).map((v) => v.rigid), reach);
    const w = prev && end && prevU < 1 ? weaponOn(prev, end, solidList, weapon, arc) : null;
    if (w) {
      const uw = prevU + (1 - prevU) * w.u;
      if (u < 0 || uw < u) u = uw;
    }
    return u;
  }
  // (slice 7b) weaponTouch's meeting, kept only when the path sent from it
  // (`arc(u)`; no `arc`: kept) meets a weapon too (pathMeets).
  function weaponOn(prev, blade, solidList, weapon, arc) {
    const w = weaponTouch(prev, blade, solidList, weapon);
    return w && arc && !pathMeets(arc(w.u), solidList, weapon) ? null : w;
  }
  // Which of `solids` the blade moving along `samples` (a strike's sent
  // path) meets first (its index, weaponTouch's `solid`), or null: the
  // item a clash on that strike gives and sounds at (3D-1, Bout.weaponHand).
  function metSolid(samples, solidList, weapon) {
    const w = metWhere(samples, solidList, weapon);
    return w ? w.solid : null;
  }
  // metSolid's meeting with where along the met solid it is: { solid,
  // along (0 base .. 1 tip; 0 for a plate) }, or null (the sound project:
  // which part of the met item sounds).
  function metWhere(samples, solidList, weapon) {
    if (!samples || !samples.length || !solidList || !solidList.length) return null;
    const w0 = weaponTouch(null, samples[0], solidList, weapon);
    if (w0) return { solid: w0.solid, along: w0.along };
    for (let k = 1; k < samples.length; k++) {
      const w = weaponTouch(samples[k - 1], samples[k], solidList, weapon);
      if (w) return { solid: w.solid, along: w.along };
    }
    return null;
  }
  // Whether the blade moving along `samples` (Attack.path's) meets any of
  // `solids` (weaponTouch from sample to sample, and at the first).
  function pathMeets(samples, solidList, weapon) {
    if (!samples.length || !solidList || !solidList.length) return false;
    if (weaponTouch(null, samples[0], solidList, weapon)) return true;
    for (let k = 1; k < samples.length; k++) if (weaponTouch(samples[k - 1], samples[k], solidList, weapon)) return true;
    return false;
  }

  // Whether fighter `f`'s running swing is lost at `now` because what it
  // needs is gone (Mortal.losesSwing): `held` is Weapons.swingFor's row for
  // its kind now (null: nothing to swing), `sent` whether its strike went;
  // a punch goes on only while its own fist grasps (Hands.goesOn). `grasp`
  // is the grasp it judges by (heardGrasp's: the server's last word).
  function losesSwing(f, held, sent, now, grasp = f.grasp) {
    const { Attack, Hands, Mortal } = window, swing = f.swing;
    if (!swing) return false;
    return Mortal.losesSwing({
      sent, stage: Attack.phase(swing, now).stage, held: !!held, same: !!held && held.weapon === swing.weapon,
      // (fix-ups, call 2: a stomp goes on whatever the hands grasp)
      can: Attack.isStomp(swing) || Hands.goesOn(swing.style, swing.hand, grasp, Attack.canSwing(swing.row, swing.kind, grasp, swing.hand, swing.grip)),
    });
  }
  // What the server last said is held (holds gate `g`, Clone.holdsGate's),
  // whether or not it is shown yet: the frame waiting behind a cut's
  // reveal, else what is shown.
  const heardHolds = (g) => g.waiting || g.shown;
  // Body `body`'s grasp as the server last said it: from its caps line kept
  // in `h` (held's; bit 0 the left hand's grasp, bit 1 the right's) for a
  // cut's reveal, else `grasp` as given.
  function heardGrasp(h, body, grasp) {
    const e = h.caps.get(body);
    if (!e) return grasp;
    return { left: (e.caps & 1) === 1, right: ((e.caps >> 1) & 1) === 1 };
  }

  // Whether fighter `f`'s running swing is lost at `now` (main.js's
  // loseSwing drops it then), judged by what the server last said, not by
  // what is shown yet: what is held, from holds gate `gate`
  // (Clone.holdsGate's: heardHolds), and how its hands grasp, from the caps
  // kept in `kept` (held's: heardGrasp; else `f.grasp`). What its own hand
  // holds (one of two let go ends its swing, 3D-1), or, worn gloves or a
  // swing of no hand, what the body holds; `arms` the weapon rows, `sent`
  // whether its strike went.
  function swingLost(f, arms, gate, kept, sent, now) {
    const { Weapons } = window, swing = f.swing;
    if (!swing) return false;
    const heard = heardHolds(gate), h = Weapons.held(heard, f.id);
    const row = h && arms && arms.weapons && arms.weapons[h.weapon];
    const worn = !!row && Weapons.style(row) === "fists";
    const held = worn || !swing.hand ? Weapons.swingFor(arms, heard, f.id, swing.kind) : Weapons.swingFor(arms, heard, f.id, swing.kind, swing.hand);
    return losesSwing(f, held, sent, now, heardGrasp(kept, f.id, f.grasp));
  }

  // Fighter `f` is told to swing by `order` ({ kind, holdUntil, height }):
  // taken only while it has no swing running and no order waiting (one
  // order never replaces another: a heavy being held is not let go by a
  // light asked for meanwhile). Returns whether it was taken.
  function give(f, order) {
    if (f.swing || f.order) return false;
    f.order = order;
    return true;
  }

  // A body's velocity (world, m/s) from where it was (`was`) and is (`pos`)
  // over `dt` s, for a strike's speed: no faster than `top` m/s (its
  // walking pace now); a move faster than JUMP_FACTOR × `top` (or any move
  // with `top` 0, or no time) is a jump (a stance, a snapshot, R), not a
  // walk: no velocity.
  const JUMP_FACTOR = 2;
  function velocity(was, pos, dt, top) {
    if (!(dt > 0)) return [0, 0, 0];
    const v = [0, 1, 2].map((k) => (pos[k] - was[k]) / dt), s = Math.hypot(v[0], v[1], v[2]);
    if (!(s > 0)) return [0, 0, 0];
    const most = Math.max(0, top || 0);
    if (s > JUMP_FACTOR * most) return [0, 0, 0];
    return s > most ? v.map((x) => (x * most) / s) : v;
  }

  // Both fighters placed as the frame left them (every frame, not only
  // while a cut runs: a guard's push and a parry's knock-back are worked
  // out from where both stand, `clashed`): the player's `fp` at its own
  // place `p` and velocity `v` (kept, not copied), the clone's `fc` at a
  // copy of `clonePos` with its velocity from how far it moved over `dt` s,
  // no faster than `top` m/s (`velocity`).
  function place(fp, fc, p, v, clonePos, dt, top) {
    fp.position = p;
    fp.velocity = v;
    fc.velocity = velocity(fc.position, clonePos, dt, top);
    fc.position = clonePos.slice();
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
  // `grasp` (optional, 3D-1 call 12: the gloves' pressed fist): the hands
  // the swing may use in place of `f.grasp`.
  function begin(f, held, kind, variant, now, charging, aim, rig, grasp = f.grasp) {
    const { Attack, Overhead } = window;
    if (!held || f.crumpled || !Attack.canSwing(held.row, kind, grasp, held.hand, held.grip, variant)) return null;
    const feet = aim && Number.isFinite(aim.feet) ? aim.feet : 0;
    const state = aim && Number.isFinite(aim.height) ? { over: true, hover: { centre: [0, feet + aim.height, 0] }, feet } : aim;
    return Overhead.beginSwing(held, kind, variant, now, charging, state, rig, grasp);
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
  // The middle of a body's chest as posed (world y, metres): halfway from
  // its waist joint (`torsoBone`) to its neck's (`neckBone`) in `bones`
  // (Rig.matrices'); null when nothing is posed yet or a bone is unknown
  // (−1). A crouched body's chest is that much lower.
  const chestOf = (bones, torsoBone, neckBone) =>
    bones && torsoBone >= 0 && neckBone >= 0 ? (bones[16 * torsoBone + 13] + bones[16 * neckBone + 13]) / 2 : null;

  // --- What the clone's mind sees ---
  // How far (m, horizontal) weapon row `row` reaches swung in `style`
  // (Attack.style's for it and its grip): the largest horizontal distance
  // of its tip from the body's root over the active stage of its standing
  // light swing (the plain variant of the style), aimed at REACH_AIM m above
  // the feet, measured from the swing itself (Attack.path), on rig `rig`,
  // held in `grip` hands (1 or 2) by `hand`. Cached per rig, row, style,
  // grip and hand.
  const REACH_AIM = 1.3, REACH_SAMPLES = 24, reaches = new WeakMap();
  function reach(row, style, rig, grip = 1, hand = "right") {
    const { Attack, Motion, Rig } = window;
    if (!row || !rig) return 0;
    let byRow = reaches.get(rig);
    if (!byRow) reaches.set(rig, (byRow = new WeakMap()));
    let byKey = byRow.get(row);
    if (!byKey) byRow.set(row, (byKey = new Map()));
    const key = `${style}|${grip}|${hand}`;
    if (byKey.has(key)) return byKey.get(key);
    const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, style, "light");
    // (the timing does not move the path; any attack row will do)
    const def = { windup_ms: 100, active_ms: 100, recover_ms: 100, base_momentum: 0 };
    const held = { weapon: "reach", row, def, hand, grip, attack: "light" };
    const s = begin(fighter(0, 0), held, "light", variant, 0, null, { height: REACH_AIM, feet: 0 }, rig);
    let most = 0;
    if (s) {
      const root = { pos: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, lift: 0 };
      const pose = { ...root, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] };
      const angles = Motion.angles(rig, pose, Rig.zero(rig));
      for (const p of Attack.path(rig, root, angles, row, s, 0, REACH_SAMPLES)) most = Math.max(most, Math.hypot(p.tip[0], p.tip[2]));
    }
    byKey.set(key, most);
    return most;
  }
  // Stage 3E-2, the clever clone's blade (design 6.1, trying the blow): the
  // blade of weapon `w` ({ row, style, grip, hand, rig }: Bout.view's
  // `self.blade`) swung as `kind` in `variant`, aimed at `height` m above
  // the feet, over its active stage (TRIAL_SAMPLES samples, the game's own
  // swing and path, Attack.path, as `reach` measures), for a body at the
  // origin facing −z; cached per rig, row and blow, the height in
  // TRIAL_STEP buckets. `trial` answers how near (m) that blade comes to the
  // spot `fwd` m ahead, `right` m to its right
  // (default 0) and `height` m up; Infinity when it cannot swing at all.
  const TRIAL_SAMPLES = 16, TRIAL_STEP = 0.05, trialPaths = new WeakMap();
  function trialPath(w, kind, variant, height) {
    const { Attack, Motion, Rig } = window;
    if (!w || !w.row || !w.rig) return null;
    let byRow = trialPaths.get(w.rig);
    if (!byRow) trialPaths.set(w.rig, (byRow = new WeakMap()));
    let byKey = byRow.get(w.row);
    if (!byKey) byRow.set(w.row, (byKey = new Map()));
    const h = Math.round(height / TRIAL_STEP) * TRIAL_STEP;
    const key = `${w.style}|${w.grip}|${w.hand}|${kind}|${variant}|${h.toFixed(2)}`;
    if (byKey.has(key)) return byKey.get(key);
    // (the shared core's, Rust: crates/core/src/attack.rs, the same swing
    // and path bit for bit)
    if (window.Core && window.Core.trialPath && Motion.coreRig) {
      const samples = window.Core.trialPath(Motion.coreRig(w.rig).h, w.row, w.style, w.grip, w.hand, kind, variant, height);
      byKey.set(key, samples);
      return samples;
    }
    const def = { windup_ms: 100, active_ms: 100, recover_ms: 100, base_momentum: 0 };
    const held = { weapon: "trial", row: w.row, def, hand: w.hand, grip: w.grip, attack: kind };
    let samples = null;
    try {
      const s = begin(fighter(0, 0), held, kind, variant, 0, null, { height: h, feet: 0 }, w.rig);
      if (s) {
        const root = { pos: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, lift: 0 };
        const pose = { ...root, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] };
        const angles = Motion.angles(w.rig, pose, Rig.zero(w.rig));
        samples = Attack.path(w.rig, root, angles, w.row, s, 0, TRIAL_SAMPLES).map((p) => ({ base: p.base, tip: p.tip }));
      }
    } catch (e) {
      samples = null;
    }
    byKey.set(key, samples);
    return samples;
  }
  // (`at`, stage 3E-4: the spot's own height when it is not the aim's: a
  // blow aimed at `height` tried against a crouched head)
  function trial(w, kind, variant, height, fwd, right = 0, at = height) {
    const samples = trialPath(w, kind, variant, height);
    if (!samples || !samples.length) return Infinity;
    const P = [right, at, -fwd];
    let best = Infinity;
    for (const { base, tip } of samples) {
      const d = [tip[0] - base[0], tip[1] - base[1], tip[2] - base[2]], q = [P[0] - base[0], P[1] - base[1], P[2] - base[2]];
      const dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      const t = dd > 0 ? Math.max(0, Math.min(1, (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / dd)) : 0;
      best = Math.min(best, Math.hypot(q[0] - t * d[0], q[1] - t * d[1], q[2] - t * d[2]));
    }
    return best;
  }
  // --- A swing fits its range (deeper cuts, slice 6) ---
  // How far (m) fighter `f`'s swing `swing`, just let go, is moved along
  // its body's front so that the blade's outer part passes through its foe
  // `foe` (a fighter, with `position` and `velocity`) where the foe will be
  // when it meets (Attack.fit takes it): 0 with no foe, a foe not within
  // `k.coneDeg` of the body's front, a swing that does not fit (Attack.fits),
  // or a foe out of reach (more than `k.aheadM` past the swing's own). The
  // swing's own range is where its fit point (`k.atPm` of the weapon out
  // from its base) comes furthest forward over its active stage, standing
  // (`fitReach`); the foe's distance is now's, less the two bodies' closing
  // speed over the time until then, never nearer than the two bodies'
  // radii (`k.nearM`). Too near, the arc comes back as far as `k.backM`
  // (and the waist allows: Attack.fit). The player's, the clone's and the
  // bots' swings alike (main.js's stepSwing).
  const FIT_SAMPLES = 24, FIT_PITCH = 0.05, fitReaches = new WeakMap();
  function fitKnobs(values = {}) {
    const v = (key, d) => (Number.isFinite(Number(values[key])) ? Number(values[key]) / 1000 : d);
    return { on: v("swing.fit", 1) > 0, atPm: v("swing.fit_at_pm", 500), aheadM: v("swing.fit_ahead_mm", 300) / 1000, backM: v("swing.fit_back_mm", 300) / 1000, coneDeg: v("swing.fit_cone_deg", 45), nearM: v("swing.fit_near_mm", 500) / 1000,
      // (slice 6b: the step back, Bout.fitPlan)
      stepM: v("swing.step_mm", 250) / 1000, stepMinM: v("swing.step_min_mm", 30) / 1000, stepDelayMs: v("swing.step_delay_ms", 0), stepClosingM: v("swing.step_closing_mm_s", 500) / 1000 };
  }
  // The swing's own range: { reach (m, forward of the root, standing), u
  // (0..1 of the active stage, where) } for the point `atPm` out along its
  // weapon; cached per rig, row and swing (style, grip, hand, kind, variant,
  // aim in FIT_PITCH steps).
  function fitReach(rig, swing, atPm) {
    const { Attack, Motion, Rig } = window, row = swing && swing.row;
    if (!rig || !row) return null;
    let byRow = fitReaches.get(rig);
    if (!byRow) fitReaches.set(rig, (byRow = new WeakMap()));
    let byKey = byRow.get(row);
    if (!byKey) byRow.set(row, (byKey = new Map()));
    const pitch = Math.round(((swing.aim && swing.aim.pitch) || 0) / FIT_PITCH) * FIT_PITCH;
    const key = `${swing.style}|${swing.grip || 1}|${swing.hand || "right"}|${swing.kind}|${swing.variant}|${pitch.toFixed(2)}|${atPm}`;
    if (byKey.has(key)) return byKey.get(key);
    const copy = { ...swing, aim: { ...swing.aim, pitch }, fit: undefined, fitEase: undefined, stoppedAt: null, pause: undefined };
    const root = { pos: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, lift: 0 };
    const pose = { ...root, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] };
    let out = null;
    try {
      const angles = Motion.angles(rig, pose, Rig.zero(rig)), at = atPm / 1000;
      const path = Attack.path(rig, root, angles, row, copy, 0, FIT_SAMPLES);
      path.forEach((p, i) => {
        // (a body at yaw 0 faces −z)
        const fwd = -(p.base[2] + (p.tip[2] - p.base[2]) * at);
        if (!out || fwd > out.reach) out = { reach: fwd, u: i / (FIT_SAMPLES - 1) };
      });
    } catch (e) {
      out = null;
    }
    byKey.set(key, out);
    return out;
  }
  // How far the swing's arc moves along the body's front (metres; Attack.fit).
  function fit(rig, f, foe, swing, now, k) {
    return fitPlan(rig, f, foe, swing, now, k).shift;
  }
  // (slice 6b) The whole plan: { shift (the arc's move, metres, as `fit`),
  // step (metres the body steps back from its foe, 0 for none), plant (its
  // feet stop carrying it toward the foe while the swing runs), away ([x, z]
  // unit, from the foe) }. Too near for the waist alone (`backM`), the body
  // plants (its own approach stops: the foe's alone closes) and, still too
  // near by more than `stepMinM`, steps back the rest, at most `stepM`.
  // (Not when, stopped, the foe would be out of its reach: then it comes on.)
  // `grounded` false (in the air): neither.
  const NO_PLAN = { shift: 0, step: 0, plant: false, away: null };
  function fitPlan(rig, f, foe, swing, now, k, grounded = true) {
    const { Attack } = window;
    if (!k || !k.on || !swing || swing.held || !Attack.fits(swing) || !foe || !foe.position || !f || !f.position || !f.root) return NO_PLAN;
    const p = f.position, q = foe.position, dx = q[0] - p[0], dz = q[2] - p[2], d = Math.hypot(dx, dz);
    if (!(d > 0)) return NO_PLAN;
    const yaw = f.root.yaw || 0, front = [-Math.sin(yaw), -Math.cos(yaw)];
    if ((front[0] * dx + front[1] * dz) / d < Math.cos((k.coneDeg * Math.PI) / 180)) return NO_PLAN;
    const own = fitReach(rig, swing, k.atPm);
    if (!own) return NO_PLAN;
    const v = f.velocity || [0, 0, 0], w = foe.velocity || [0, 0, 0];
    const mine = (v[0] * dx + v[2] * dz) / d, theirs = -(w[0] * dx + w[2] * dz) / d;
    const when = Math.max(0, swing.t0 + swing.windup + (swing.holdMs || 0) + own.u * swing.active - now) / 1000;
    const shift = Math.max(k.nearM, d - (mine + theirs) * when) - own.reach;
    if (shift > k.aheadM) return NO_PLAN;
    // (what the waist can really carry it back: its bend's limits, Attack.fitRange)
    const range = Attack.fitRange(rig, swing), back = Math.max(-k.backM, range ? range[0] : -k.backM);
    if (shift >= back || !grounded || !(k.stepM > 0)) return { ...NO_PLAN, shift: Math.max(-k.backM, shift) };
    // planted: its own approach stops at once
    const planted = Math.max(k.nearM, d - theirs * when) - own.reach, away = [-dx / d, -dz / d];
    // (stopped, it would fall short: it keeps coming, the waist does what it can)
    if (planted > k.aheadM) return { ...NO_PLAN, shift: Math.max(-k.backM, shift) };
    // (a step only for a body coming in faster than `stepClosingM`: standing
    // close, the waist alone; the step lost more than it gained there)
    const need = back - planted, step = need > k.stepMinM && mine >= k.stepClosingM ? Math.min(k.stepM, need) : 0;
    return { shift: Math.max(-k.backM, Math.min(k.aheadM, planted + step)), step, plant: true, away };
  }
  // What a body `id` shows of its hands (Net's `holds`, the arms' rows):
  // { armed (a weapon, not a plate nor the gloves, in a hand), hand (that
  // hand, the right first; null), gloves, shield (the hand holding a plate;
  // null) }. What a person standing there sees.
  // (fix-ups 3: and `family`, the armed weapon's guard family as
  // Attack.guardFamily has it, its grip two when both hands hold that item;
  // `plate`, the shield's row name: what its guard covers, Blade.COVER)
  function handsOf(arms, holds, id) {
    const { Attack } = window, out = { armed: false, hand: null, gloves: false, shield: null };
    if (!arms || !holds) return out;
    for (const [hand, n] of [["right", 1], ["left", 0]]) {
      const h = holds.get(`${id}:${n}`), row = h && arms.weapons ? arms.weapons[h.weapon] : null;
      if (!row) continue;
      const st = Attack.style(row);
      // (the gun range: a gun in hand is armed, whatever its blows' style)
      if (arms.guns && arms.guns[h.weapon] && !out.armed) { out.armed = true; out.hand = hand; out.family = Attack.carryOf(row, 1); continue; }
      if (st === "shield") { if (!out.shield) { out.shield = hand; out.plate = h.weapon; } }
      else if (st === "fists") { out.gloves = true; out.family = out.family || "fists"; }
      else if (!out.armed) {
        const o = holds.get(`${id}:${1 - n}`);
        out.armed = true; out.hand = hand; out.family = Attack.carryOf(row, o && o.item === h.item ? 2 : 1);
      }
    }
    return out;
  }
  // The view Mind.decide takes, for fighter `f` (its grasp, swing and
  // order) fighting its foe, `fighting` whether the mind is on:
  //   me = { pos, yaw, posture (its place: Clone.create's), caps (its caps
  //     bits, null: whole), held (Weapons.swingFor's light row for it;
  //     holding nothing, the bare fist's; null: unknown), radius (m), wind
  //     and capacity (its Wind store's; not told: a whole body's 1000,
  //     full) }
  //   you = { pos (feet, world), posture (0 standing), caps, radius, chest
  //     (world y of the middle of its chest, or null), top (world y of its
  //     highest point, or null), centre (world, the middle of its placed
  //     body, or null: unknown), id (its body, optional: its `reach` is
  //     measured from what it holds), yaw (optional: its facing) }
  //   items = [{ id, pos, row (its weapon's row, or null) }]: what lies on
  //     the floor; the gloves (a "fists" row) are not a weapon to take up.
  // `rig` measures the reach (reach). Unknown chest and top heights are
  // AIM_CHEST above the foe's feet. Other is `down` when its posture is not
  // standing. Self is `swinging` while its swing runs or an order waits;
  // its `style` and `hand` are what it swings (Attack.style; null and the
  // right hand when unknown).
  const AIM_CHEST = 1.3;
  // Told what is held (`me.holds`, Net's, with `me.arms`, 3D-1), `held` is
  // the light swing of its weapon hand's item (weaponSwing): the right
  // when that holds a weapon, else the left (Clone.weapon's rule); holding
  // nothing, the bare fist's. `armed` is then "a weapon in either hand".
  // The light swing body `id` makes with its weapon hand (see above).
  // A shield is not its weapon (stage 3D-3, spec section 9): the hand is
  // Clone.weapon's (the one rule, also its carry's and guard's); holding
  // nothing, the bare fist.
  function weaponSwing(arms, holds, id) {
    const { Weapons, Clone } = window, w = Clone.weapon(holds, id, arms);
    return w ? Weapons.swingFor(arms, holds, id, "light", w.hand) : Weapons.swingFor(arms, holds, id, "light");
  }
  // Which of body `id`'s hands hold nothing (`holds`: Net's; null: not
  // told, both taken as empty).
  const emptyHands = (holds, id) => ({ left: !(holds && holds.get(`${id}:0`)), right: !(holds && holds.get(`${id}:1`)) });
  // The line asking the server that body `f.id` take up floor item `take`
  // (the mind's; null: none), or null when it asks nothing: none asked, one
  // of its swaps already awaits its reply (`pending`), or a running cut (of
  // `cuts`) strikes it (what its hands hold is shown only at that cut's
  // reveal: until then it may look unarmed with its weapon already taken).
  // `hand` (optional, 3D-1: the mind's `takeHand`) names the empty hand it
  // goes to.
  // `from` (optional, stage 3E): "rack" when `take` is a rack place.
  function takeLine(f, take, pending, cuts, hand, from) {
    if (take === null || take === undefined || pending) return null;
    if (heldBodies(cuts).has(f.id)) return null;
    return window.Rack.line(from === "rack" ? { kind: "rack", place: take } : { kind: "floor", id: take }, f.id, hand);
  }
  // The reach of a held swing (weaponSwing's; null: 0), as `reach` measures it.
  const heldReach = (held, rig) => (held ? reach(held.row, window.Attack.style(held.row, held.grip), rig, held.grip, held.hand) : 0);
  // Stage 3E, the clever clone's second slice: `me.body` (optional: what
  // the browser knows of its body, Feet.hurt's facts) is passed through as
  // `self.body`; each item may name its weapon (`rowId`, the arms' key) and
  // is then marked `two` when that row is held only in two hands
  // (Weapons.grips); `rack` (optional: Net's rack map, place → { item,
  // weapon }) gives `rack`: [{ place, item, pos, weapon, two }], the places
  // filled and not held (Rack.shown), a weapon as the floor's rule.
  const isWeapon = (row) => !!row && window.Weapons.style(row) !== "fists" && window.Weapons.style(row) !== "shield";
  function twoOnly(arms, id, row) {
    if (!row) return false;
    const g = arms && id ? window.Weapons.grips(arms, id) : [];
    return g.length ? !g.includes(1) : Number(row.hands) >= 2;
  }
  function rackView(rack, holds, arms) {
    if (!rack || !arms || !arms.weapons) return [];
    const at = new Map(window.Rack.places().map((p) => [p.place, p.pos]));
    // (the first row only: the clone fights as it did before the second row)
    return window.Rack.shown(rack, holds).filter((s) => s.place < window.Rack.ROW).map((s) => {
      const row = arms.weapons[s.weapon] || null;
      return { place: s.place, item: rack.get(s.place).item, pos: at.get(s.place), weapon: isWeapon(row), two: twoOnly(arms, s.weapon, row) };
    });
  }
  // (stage 3E-4) { blade } of a held swing, as `self.blade` is made; {} for none
  function bladeOf(held, rig) {
    if (!held || !rig) return {};
    return { blade: { row: held.row, style: window.Attack.style(held.row, held.grip), grip: held.grip || 1, hand: held.hand === "left" ? "left" : "right", rig } };
  }
  function view(f, fighting, me, you, items, rig, rack) {
    const { Attack, Mortal, Weapons } = window;
    const st = (caps) => Mortal.state(caps === undefined ? null : caps);
    const held = me.holds && me.arms ? weaponSwing(me.arms, me.holds, f.id) : me.held || null;
    const swing = f.swing;
    const chest = Number.isFinite(you.chest) ? you.chest : you.pos[1] + AIM_CHEST;
    return {
      fighting: !!fighting,
      self: {
        pos: me.pos, yaw: me.yaw, posture: me.posture || 0, alive: st(me.caps) !== "dead", awake: st(me.caps) === "alive",
        // (armed: an item without a plate held, stage 3D-3; `empty`: the
        // hands that hold nothing, where a take may go)
        grasp: { left: !!f.grasp.left, right: !!f.grasp.right }, armed: !!held && !held.bare && !Attack.plateOf(held.row),
        empty: emptyHands(me.holds, f.id),
        reach: heldReach(held, rig),
        style: held ? Attack.style(held.row, held.grip) : null, hand: held && held.hand === "left" ? "left" : "right",
        radius: me.radius, swinging: !!swing || !!f.order,
        readyAt: swing ? Attack.activeEnd(swing) + swing.recover : 0,
        // (when its blow is over: the end of the active stage; only while a swing runs)
        ...(swing ? { strikeEnd: Attack.activeEnd(swing) } : {}),
        wind: Number.isFinite(me.wind) ? me.wind : 1000, capacity: Number.isFinite(me.capacity) ? me.capacity : 1000,
        body: me.body || null,
        // (creatures 5: its kind's flags, Creature.mind's, when told: the
        // layers that read them (Feet, Mend, Dress, Hazard) take a body
        // not told as a man)
        kind: me.kind || null,
        // (stage 3E-2: what its blade trials swing, told the holds and rig)
        blade: held && me.holds && me.arms && rig ? { row: held.row, style: Attack.style(held.row, held.grip), grip: held.grip || 1, hand: held.hand === "left" ? "left" : "right", rig } : null,
      },
      other: {
        pos: you.pos, radius: you.radius, alive: st(you.caps) !== "dead", awake: st(you.caps) === "alive",
        down: (you.posture || 0) !== 0, chest, top: Number.isFinite(you.top) ? you.top : chest,
        centre: Array.isArray(you.centre) && you.centre.every(Number.isFinite) ? you.centre : null,
        head: Array.isArray(you.head) && you.head.every(Number.isFinite) ? you.head : null,
        // (bodies, slice 1: where its neck, chest and hips lie, each bone's
        // own voxels' middle, when told: the lying aim)
        parts: you.parts && typeof you.parts === "object" ? you.parts : null,
        // (the clone's armour tactics: a standing body's shoulders, elbows
        // and knees as posed, world, when told)
        joints: you.joints && typeof you.joints === "object" ? you.joints : null,
        // (stage 3E-1, the clever clone's feet: the reach of what the foe
        // holds, by the same rule and measure as its own, when its body
        // `you.id` and the holds are told, else null; and its facing)
        reach: me.holds && me.arms && Number.isFinite(you.id) ? heldReach(weaponSwing(me.arms, me.holds, you.id), rig) : null,
        yaw: Number.isFinite(you.yaw) ? you.yaw : null,
        // (stage 3E-3: a swing of theirs running, the cowering clone's flinch)
        swinging: !!you.swinging,
        // (stage 3E-3: what can be seen of that swing, Ward.seen's, for the
        // clone's guard; only when told one)
        ...(you.swing ? { swing: you.swing } : {}),
        // (stage 3E-2: what its hands show, told the holds; and what else
        // can be seen of it, `you.look`, main.js's: guard, opened, a swing
        // recovering, wounds, legs: passed as told, null when not)
        hands: me.holds && me.arms && Number.isFinite(you.id) ? handsOf(me.arms, me.holds, you.id) : null,
        look: you.look || null,
        // (stage 3E-4: the blade its hands show, as its own `blade`, for the
        // trial of a duck under its swing; only told the holds and rig)
        ...(you.blade === undefined && me.holds && me.arms && rig && Number.isFinite(you.id) ? bladeOf(weaponSwing(me.arms, me.holds, you.id), rig) : {}),
      },
      // (a shield is not a weapon to take up: stage 3D-3)
      items: (items || []).map((it) => ({ id: it.id, pos: it.pos, weapon: !!it.row && Weapons.style(it.row) !== "fists" && Weapons.style(it.row) !== "shield", two: twoOnly(me.arms, it.rowId, it.row) })),
      rack: rackView(rack, me.holds, me.arms),
    };
  }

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
  // pieces should go now). Only the owner's records change. (Instant hits,
  // slice 2: a pause already running, one started at contact, is kept and
  // only lengthened to `pauseMs` from now: `pause`; 0 starts none.)
  function answer(fighters, t, reply, now, pauseMs) {
    const f = ownerOf(fighters, t), c = cutFor(f, t);
    if (!c) return null;
    c.pending = false;
    window.Cut.free(c.q, reply.pieces);
    c.replyAt = now; // (Cut.finishAt)
    // (blades turned by armour, shown: worn armour that turned the edge
    // or point stops the blade where it turned it, if that came first)
    const turned = reply.turnedPm >= 0 ? reply.turnedPm : -1;
    const stopPm = turned >= 0 && !(reply.stoppedPm >= 0 && reply.stoppedPm < turned) ? turned : reply.stoppedPm;
    // (a swing a clash already halted, showClash, is not stopped again)
    if (stopPm >= 0 && f.swing === c.swing && !isStopped(f.swing)) {
      // stopped where the server says (per mille of the sent path's time,
      // contact to the end of the active stage), or where the blade is if
      // it has gone further; past the active stage it is not stopped
      const ph = window.Attack.phase(f.swing, now);
      if (ph.stage === "windup" || ph.stage === "active") {
        f.swing.stoppedAt = window.Cut.stopAt(c.uAt, stopPm, ph.stage === "active" ? ph.u : 0, c.uEnd);
        pause(f.swing, now, pauseMs);
        if (turned >= 0 && stopPm === turned) glance(f, c.travel, now);
      }
    }
    return c;
  }
  // (Blades turned by armour, shown) Fighter `f`'s blade, turned by
  // armour at `now`, springs back against its travel `travel` (world; none:
  // no spring), GLANCE_SHARE of a full give (Attack.give), as a stopped
  // blade gives at a clash.
  const GLANCE_SHARE = 0.45;
  function glance(f, travel, now) {
    if (!f || !travel) return;
    const l = Math.hypot(travel[0], travel[1], travel[2]);
    if (!(l > 1e-6)) return;
    f.give = { dir: travel.map((x) => -x / l), since: now, share: GLANCE_SHARE };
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
  // The socket closed: nothing sent will be answered, and no weapon gives.
  function closed(replies, fighters) {
    window.Cut.forget(replies);
    for (const f of fighters) {
      if (f.cut) f.cut.pending = false;
      f.give = null;
    }
  }

  // --- Weapons clashing (3B-1) ---
  // A `clash` frame (Net's { attacker, defender, outcome "T"|"S"|"B",
  // atPm, leftPm, dir }) comes just before the `struck` of the strike it
  // answers (the oldest awaiting one). What it does to the fighters:
  //   T (the attacker goes through): the defender's weapon is knocked aside
  //     (gives fully along the attacker's travel) and its swing, if one was
  //     swinging (weaponState's S), halts;
  //   S (the attacker is stopped): the attacker's swing halts at the
  //     meeting (`atPm` along its sent path, as its `struck`'s stopped_pm
  //     will say) and the defender's weapon gives a little;
  //   B (both stop): both swings halt, and each weapon gives back from the
  //     other.
  // Every running swing of the two (windup, hold or active, not stopped)
  // pauses (the hit pause, call 9). A halted swing reads carried from then
  // on (weaponState, ruling R2) and sends no strike of its own (main.js).
  // GIVE_SHARE: how much of a full give (Attack.give) each outcome's give
  // is: a knock aside, a stopped blade's push, both stopping.
  const GIVE_SHARE = Object.freeze({ T: 1, S: 0.35, B: 0.5 });
  const isStopped = (swing) => swing.stoppedAt !== null && swing.stoppedAt !== undefined;
  // Whether fighter `f`'s swing is running and not stopped at `now`.
  function swingLive(f, now) {
    if (!f || !f.swing || isStopped(f.swing)) return false;
    const stage = window.Attack.phase(f.swing, now).stage;
    return stage === "windup" || stage === "hold" || stage === "active";
  }
  // What clash `msg` does at `now` (pure: nothing changes): { halts (the
  // fighter ids whose swings halt), pauses (whose swings pause), gives
  // ([{ id, dir (unit, world), since, share (GIVE_SHARE's) }]), at (where
  // it sounds: the attacker's blow's place, Bout.strikeLine's `at`; null
  // when not known), guard (the struck weapon was guarding, `msg.guard`:
  // { id (the blocker), pushMm, openMs, taken (the whole units of momentum
  // the guard took, stage 3C: what its wind pays; 0 when the frame does
  // not say), dir (the blow's travel, unit,
  // world: where a knocked-open arm is thrown), away (the way the blocker
  // is pushed: unit, on the floor, from the attacker's place to the
  // blocker's, `position`; the blow's travel on the floor when that is not
  // known), at (the meeting: the attacker's cut sent at `sentAt`, `atPm`
  // of its line's `spanMs` on; `now` when that is not known) }; null
  // otherwise), parry (the blow was parried, `msg.parry`, stage 3B-3: {
  // id (the attacker), backMm, openMs, away (the way the attacker is
  // knocked back: unit, on the floor, from the parrier's place to the
  // attacker's; the blow's travel reversed on the floor when either place
  // is unknown or they stand on one spot), at (the meeting, as guard's) };
  // the parrying weapon gives nothing, and the attacker halts and pauses as
  // on any S; null otherwise) }. `t` (optional) is the tag of the strike it answers
  // (the oldest awaiting a reply): when that is not the attacker's running
  // swing (the clone's test strike), no swing of the attacker's halts or
  // pauses.
  function clashed(fighters, msg, now, t) {
    const out = { halts: [], pauses: [], gives: [], at: null, guard: null, parry: null };
    const byId = (id) => fighters.find((f) => f.id === id) || null;
    const a = byId(msg.attacker), d = byId(msg.defender);
    const n = Math.hypot(msg.dir[0], msg.dir[1], msg.dir[2]);
    const dir = n > 0 ? msg.dir.map((x) => x / n) : [0, 0, 0], back = dir.map((x) => (x === 0 ? 0 : -x));
    const own = !!a && !!a.cut && a.cut.pending && !!a.swing && a.swing === a.cut.swing && (!t || (t.owner === a.id && t.id === a.swing.id));
    const att = own && swingLive(a, now) ? a : null, def = swingLive(d, now) ? d : null;
    if (own) out.at = a.cut.at || null;
    for (const f of [att, def]) if (f) out.pauses.push(f.id);
    const give = (f, way) => { if (f) out.gives.push({ id: f.id, dir: way, since: now, share: GIVE_SHARE[msg.outcome] }); };
    if (msg.outcome === "T") {
      if (def) out.halts.push(def.id);
      give(d, dir);
    } else if (msg.outcome === "S") {
      if (att) out.halts.push(att.id);
      if (!msg.parry) give(d, dir);
    } else if (msg.outcome === "B") {
      for (const f of [att, def]) if (f) out.halts.push(f.id);
      give(d, dir);
      if (own) give(a, back);
    }
    const c = own ? a.cut : null, at = c && Number.isFinite(c.sentAt) && Number.isFinite(c.spanMs) ? c.sentAt + (msg.atPm * c.spanMs) / 1000 : now;
    // the way along the floor from the attacker to the defender (the blow's
    // own travel when either place is unknown or they stand on one spot)
    const pa = a && a.position, pd = d && d.position;
    const ax = pa && pd ? pd[0] - pa[0] : 0, az = pa && pd ? pd[2] - pa[2] : 0, al = Math.hypot(ax, az);
    const hl = Math.hypot(dir[0], dir[2]);
    const away = al > 1e-6 ? [ax / al, 0, az / al] : hl > 0 ? [dir[0] / hl, 0, dir[2] / hl] : [0, 0, 0];
    // the blocker is pushed back along it
    if (msg.guard) out.guard = { id: msg.defender, pushMm: msg.guard.pushMm, openMs: msg.guard.openMs, taken: Math.max(0, Number(msg.guard.taken) || 0), dir, away, at };
    // the parried attacker is knocked back the other way
    if (msg.parry) out.parry = { id: msg.attacker, backMm: msg.parry.backMm, openMs: msg.parry.openMs, away: away.map((x) => (x === 0 ? 0 : -x)), at };
    // an edge bitten into a wooden shield (stage 3D-3): the attacker held
    // `ms` longer where it stopped (`halt`); no key without one, as before
    if (Number(msg.bite) > 0) out.bite = { id: msg.attacker, ms: Number(msg.bite) };
    return out;
  }
  // Fighter `f`'s running swing halts at `now` for clash `msg`: the
  // attacker's where the meeting is along its sent path (Cut.stopAt, as
  // `answer` stops it), any other's where it is now (the start of its
  // active stage while it winds up or holds; a held one is let go); then
  // it pauses `pauseMs`, the attacker's `msg.bite` ms longer (stage 3D-3:
  // an edge a wooden shield stopped is held there, its blade where it
  // stopped, its recovery that much later, so no swing begins meanwhile
  // that the server would refuse `clashed`). Returns whether it halted.
  function halt(f, msg, now, pauseMs) {
    const { Attack, Cut } = window, swing = f.swing, c = f.cut;
    if (!swingLive(f, now)) return false;
    const ph = Attack.phase(swing, now), uNow = ph.stage === "active" ? ph.u : 0;
    const mine = f.id === msg.attacker && c && c.swing === swing && Number.isFinite(c.uAt);
    swing.stoppedAt = mine ? Cut.stopAt(c.uAt, msg.atPm, uNow, c.uEnd) : uNow;
    if (swing.held) Attack.release(swing, now);
    pause(swing, now, pauseMs + (f.id === msg.attacker && Number(msg.bite) > 0 ? Number(msg.bite) : 0));
    return true;
  }
  // The swing's clock is held from `now` for `pauseMs` (holdClock), or to
  // then if it is already held.
  function pause(swing, now, pauseMs) {
    const until = now + pauseMs;
    swing.pause = swing.pause ? { from: swing.pause.from, until: Math.max(swing.pause.until, until) } : { from: now, until };
  }
  // Clash `msg` shown at `now` (`clashed`, then done): the swings halt and
  // pause `pauseMs`, the weapons' gives start (each fighter's `give`).
  // Returns `clashed`'s answer.
  function showClash(fighters, msg, now, pauseMs, t) {
    const out = clashed(fighters, msg, now, t), byId = (id) => fighters.find((f) => f.id === id);
    for (const id of out.halts) halt(byId(id), msg, now, pauseMs);
    for (const id of out.pauses) if (!out.halts.includes(id)) pause(byId(id).swing, now, pauseMs);
    for (const g of out.gives) byId(g.id).give = { dir: g.dir, since: g.since, share: g.share };
    return out;
  }
  // How much give `g` (a fighter's `give`, null: none) leaves at `now`,
  // 0..1: its share at once, falling to nothing over `ms` (clash.give_ms)
  // and nothing after (or with no time).
  function giving(g, now, ms) {
    if (!g || !(ms > 0)) return 0;
    const e = (now - g.since) / ms;
    if (!(e >= 0) || e >= 1) return 0;
    return g.share * (1 - e) * (1 - e);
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
  // Body `body` (the clone) was made anew in play, a new body in the dead
  // one's id (a spawn, fix-ups 4.6): a cut begun before it (a charge held
  // over the spawn, or a strike that named the dead one) holds nothing of
  // the new one. Each running cut of `cuts` that strikes it stops striking
  // it (the fighter's next swing fights the new one: `f.other` is kept),
  // and what it held is handed back to be shown now: { changes (in the
  // order they came), freed (the pieces it freed, to start moving) }.
  function remade(cuts, body) {
    const out = { changes: [], freed: [] };
    for (const c of cuts) {
      if (!strikes(c, body)) continue;
      out.changes.push(...window.Cut.flush(c.q));
      out.freed.push(...window.Cut.freed(c.q));
      if (c.other === body) c.other = null;
      c.targets.delete(body);
    }
    return out;
  }
  // The holds gate `g` (Clone.holdsGate) once a cut is over: what waited is
  // shown but for the hands of the bodies a running cut still strikes
  // (`still`, heldBodies), which keep waiting. Returns the gate.
  function revealHolds(g, still) {
    if (g.waiting && still.size) return window.Clone.holdsArrive(g, g.waiting, true, still);
    return window.Clone.holdsReveal(g);
  }

  return { fit, fitPlan, fitKnobs, fitReach,
    fighter, placed, speedToward, strikeLine, begin, input, aimHeight, chestOf, reach, trial, trialPath, handsOf, TRIAL_STEP, view, takeLine, REACH_AIM, AIM_CHEST,
    firstTouch, lastTouch, wielded, weaponHand, parriedHand, solids, stowedSolid, weaponTouch, weaponOn, weaponState, travel, tracker, track, swingTravel, MAX_TRAVEL_MM_S, MAX_GAP_MS, pathMeets, metSolid, metWhere, weaponSwing, losesSwing, heardHolds, heardGrasp, swingLost, give, velocity, place, JUMP_FACTOR,
    tag, testTag, isTest, key, ownerOf, cutFor, cuts, answer, glance, GLANCE_SHARE, refuse, refusal, closed,
    clashed, halt, pause, showClash, giving, GIVE_SHARE,
    held, strikes, holderOf, holding, heldBodies, lastCut, keepCaps, takeCaps, release, revealHolds,
    waitsForRecord, keepEarly, routeEarly, dropEarly, forgetEarly, WHOLE_WAIT_MS, holdWhole, staleWhole, clearBody, remade,
  };
})();
