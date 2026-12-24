// The movement bench's clips and its measures: every pose, step, stroke,
// fall and rise of a humanoid body, posed by the game's own code in the
// order main.js poses the player, and how far each frame's body stands in
// itself. Shared by the page (page.js) and the command line (measure.mjs).
//
// `Bench.make(data)`, data the server's dump (game/examples/bodies_dump.rs)
// → { rig, skin, rest, clips: [{ group, name, seconds, make() → step(t) }] }.
// A clip's `make` gives a fresh run; its `frame(t)` must be asked in rising
// t (the feet, postures and ragdoll go on from the last): `Bench.record`
// runs one whole into a list of frames { bones, root, held }.
window.Bench = (() => {
  const STEP = 1 / 60;
  const ME = 1;

  function make(data) {
    const { Rig, Motion, Attack, Weapons, Voxels, Cut, Crouch, Hands, Guard, Overhead, Ragdoll, Pieces, Clone, Gun, Handling } = window;
    const mm = data.voxel_mm, metre = mm / 1000, arms = data.arms;
    const rig = Rig.build(data.anatomy, mm), skin = Rig.skin(rig, mm), rest = Rig.rest(rig);
    const set = Voxels.create();
    for (const [p, x, y, z, t] of data.bodies.male.voxels) Voxels.put(set, p, x, y, z, t, 0, null, 0);
    const rigid = Cut.rigid(set, skin, metre), hull = Motion.hull(rig, rigid, metre / 2);
    const clips = [];
    const add = (group, name, seconds, start, extra) => clips.push({ group, name, seconds, make: start, ...extra });

    // What it holds: { id, grip, hand } → the item as main.js's carriedBy has it
    const held = (h) => (h ? { ...h, hand: h.hand || "right", row: Attack.rowFor(arms.weapons, h.id, h.grip) } : null);
    const item = (h) => (h ? { id: h.id, row: h.row, hand: h.hand } : null);

    // One run of a body: `s` its pose state, moved on by `drive(s, t)`
    function run(o) {
      const h = held(o.held), s = {
        pos: [0, 0, 0], yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 0, vy: 0, look: { yaw: 0, pitch: 0 }, travel: [0, 1],
        feet: Motion.feet(), hull, stand: [true, true], hands: [true, true], lame: 1, down: false, ...o.state,
      };
      const a = Rig.zero(rig), off = {}, two = {};
      if (o.settle) Motion.settle(s, o.settle[0], o.settle[1]);
      let first = true, rag = null;
      return (t) => {
        const dt = first ? 0 : STEP;
        s.t = 2 + t;
        if (o.drive) o.drive(s, t);
        s.stride += s.speed * dt;
        // (settled into its walk before the first frame)
        if (first && s.speed > 0) for (let i = 0; i < 90; i++) { s.stride += s.speed * STEP; Motion.step(rig, s, STEP); }
        Motion.step(rig, s, dt);
        const target = o.posture ? o.posture(t) : 0;
        Motion.posture(rig, s, target, dt, first ? undefined : a, o.span);
        first = false;
        Motion.angles(rig, s, a);
        const upright = s.posture.to === 0 && s.posture.u >= 1, swing = o.swing ? o.swing() : null, now = 1000 * t;
        const crumpled = s.posture.to === 4 || s.posture.to === 3 || (!upright && s.posture.from !== 0);
        const row = h && h.row;
        if (!crumpled && (h || swing)) {
          Attack.apply(rig, a, swing, now, row, h ? h.hand : undefined, h ? h.grip : undefined);
          if (o.guard && !swing) Attack.guard(rig, a, row || null, h ? h.hand : "right", h ? h.grip : undefined, o.guard, 1);
        } else if (o.guard) Attack.guard(rig, a, null, "right", undefined, o.guard, 1);
        else if (swing) Attack.apply(rig, a, swing, now, row, h ? h.hand : undefined, h ? h.grip : undefined);
        Rig.clamp(rig, a);
        // (a gun: its own hold in place of the blade's, as main.js's gunPose)
        let shown = null;
        if (o.gun && !crumpled) {
          shown = o.gun(rig, a, s, t);
          Motion.floor(rig, s, a);
          const root = Motion.root(s, a);
          return { bones: Rig.matrices(rig, root, a), angles: a, root, held: h ? { ...item(h), gun: shown } : null, s, look: { pitch: s.aimPitch || 0 } };
        }
        if (!crumpled && row) {
          const sw = swing || null, second = Hands.secondHand(sw ? sw.style : Attack.style(row, h.grip));
          if (second === "twoHands") Attack.twoHands(rig, a, row, two, now);
          if (second === "offHand") Attack.offHand(rig, a, row, off, now);
        }
        Motion.floor(rig, s, a);
        const root = Motion.root(s, a);
        return { bones: Rig.matrices(rig, root, a), angles: a, root, held: crumpled ? null : item(h), s };
      };
    }

    // ---- standing and moving ----
    const SWORD = { id: "katana", grip: 2 };
    const move = (name, speed, travel, extra) => add("Moving", name, speed ? 2 * Motion.cycle(speed) / speed : 2, () => run({ state: { speed, travel, ...(extra || {}) } }));
    move("Stand", 0, [0, 1]);
    move("Walk", 1.5, [0, 1]); move("Run", 5, [0, 1]); move("Sprint", 8, [0, 1]);
    move("Walk back", 1.5, [0, -1]); move("Strafe left", 3, [1, 0]); move("Strafe right", 3, [-1, 0]);
    move("Crouch", 0, [0, 1], { crouch: 0.35 }); move("Crouch walk", 1.5, [0, 1], { crouch: 0.35 });
    move("In the air", 0, [0, 1], { air: 1, vy: 1 });

    // ---- carrying and guarding ----
    const HOLDS = [
      ["Katana, two hands", { id: "katana", grip: 2 }], ["Broadsword", { id: "broadsword", grip: 1 }], ["Mace", { id: "mace", grip: 1 }],
      ["Zweihander", { id: "zweihander", grip: 2 }], ["Sledgehammer", { id: "sledgehammer", grip: 2 }], ["Spear, two hands", { id: "spear", grip: 2 }],
      ["Spear, one hand", { id: "spear", grip: 1 }], ["Dagger", { id: "dagger", grip: 1 }], ["Fists", null],
    ];
    for (const [name, h] of HOLDS) {
      if (h) add("Carrying", name, 2 * Motion.cycle(1.5) / 1.5, () => run({ held: h, state: { speed: 1.5 } }));
      add("Guarding", name, 3, () => { const aim = { level: 0, side: 0 }; return run({ held: h, guard: aim, drive: (s, t) => { aim.level = Math.sin((t / 3) * 2 * Math.PI); aim.side = Math.sin((t / 3) * 4 * Math.PI); } }); });
    }

    // ---- strokes ----
    // A stroke as Overhead.beginSwing begins it, let go at once (a light) or
    // held a while past its windup (a heavy); looking `pitch` (radians)
    function stroke(group, label, h, kind, mv, pitch, extra) {
      const c = held(h), id = h ? h.id : Weapons.BARE, row = c ? c.row : arms.weapons[Weapons.BARE];
      const base = arms.weapons[id], own = Number(base.hands) >= 2 ? 2 : 1, attack = h && h.grip !== own ? `${kind}-${h.grip}h` : kind;
      const def = arms.attacks[`${id}/${attack}`] || arms.attacks[`${id}/${kind}`];
      if (!def) return;
      const style = Attack.style(row, h ? h.grip : 1), variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: 1e6, ...mv }, style, kind);
      const lead = 150, hold = kind === "heavy" ? 250 : 0, end = lead + def.windup_ms + hold + def.active_ms + def.recover_ms + 200;
      add(group, label, end / 1000, () => {
        let sw = null;
        const begin = () => {
          sw = Overhead.beginSwing({ weapon: id, row, def, item: 1, hands: h ? h.grip : 1, hand: c ? c.hand : "right", bare: !h, grip: h ? h.grip : 1, attack }, kind, variant, lead, { chargeMs: 900, quicken: 0.25 }, { over: false, pitch: pitch || 0, hover: null, feet: 0 }, rig, { left: true, right: true });
          Attack.release(sw, kind === "heavy" ? lead + sw.windup + hold : lead + 1);
        };
        begin();
        let now = 0;
        const crouch = mv.crouch ? 0.35 : 0;
        return run({
          held: h, guard: undefined, state: { crouch, look: { yaw: 0, pitch: pitch || 0 } },
          drive: (s, t) => { now = 1000 * t; s.crouch = crouch ? Crouch.posed(crouch, now >= lead ? sw : null, now) : 0; },
          swing: () => (now >= lead && Attack.phase(sw, now).stage !== "done" ? sw : null),
        });
      }, { variant, kind });
    }
    const MOVES = [
      ["standing", {}], ["forward", { fwd: 1 }], ["right", { side: 1 }], ["left", { side: -1 }], ["back", { fwd: -1 }],
      ["dash", { fwd: 1, boost: true }], ["crouched", { crouch: true }], ["crouched, right", { crouch: true, side: 1 }], ["crouched, left", { crouch: true, side: -1 }], ["in the air", { ground: false }],
    ];
    for (const [name, h] of HOLDS) for (const kind of ["light", "heavy"]) for (const [how, mv] of MOVES) stroke(name, `${kind}, ${how}`, h, kind, mv, 0);
    for (const [way, p] of [["up", 0.6], ["down", -0.6]]) for (const [name, h] of HOLDS) for (const how of [MOVES[0], MOVES[1]]) stroke(name, `light, ${how[0]}, looking ${way}`, h, "light", how[1], p);

    // (the middle of a part from its joint, as main.js's partMid)
    const middle = (part) => { const next = rig.parts.filter((p) => p.parent === part).map((p) => p.pivot)[0]; return next ? [0, next[1] / 2, 0] : [0, rig.parts[part] && rig.parts[part].id === "head" ? 0.08 : 0, 0]; };

    // ---- guns ----
    // Every gun as it is held: level, swept up and down, aimed, walking,
    // and a one-handed one in either hand
    const Guns = arms.guns || {}, SWEEP = (t) => 0.6 * Math.sin((t / 3) * 2 * Math.PI);
    const gun = (group, name, id, hand, hands, seconds, o = {}) => {
      const row = Guns[id], weapon = arms.weapons[id];
      if (!row || !weapon) return;
      add(group, name, seconds, () => run({
        held: { id, grip: hands, hand }, state: { speed: o.speed || 0, crouch: o.crouch || 0 },
        drive: (s, t) => { s.aimPitch = o.sweep ? SWEEP(t) : o.pitch || 0; s.look.pitch = s.aimPitch; },
        gun: (rig, a, s, t) => {
          o.t = 1000 * t;
          const p = s.aimPitch, look = [0, Math.sin(p), -Math.cos(p)], aim = o.aim || 0;
          const kind = Gun.kindOf(id, hands), g = Gun.pose(rig, a, look, hand, 0, 1, kind, id, metre, aim, o.reload && Handling ? Handling.reload(id, Math.min(1, o.t / o.reload), o.rounds || 0, hand, hands === 2 || o.free !== false) : null);
          return { side: hand, look, barrel: g && g.barrel, cant: g && g.cant, kick: 0, weapon: id, kind, miss: g && [g.miss, g.support] };
        },
      }), { gun: true });
    };
    for (const id of Object.keys(Guns)) {
      const two = Number(arms.weapons[id].hands) >= 2, hands = two || Guns[id].two_hand ? 2 : 1;
      const label = id[0].toUpperCase() + id.slice(1).replace(/-/g, " ");
      gun(label, "held", id, "right", hands, 3); gun(label, "looking up and down", id, "right", hands, 3, { sweep: true });
      gun(label, "aimed", id, "right", hands, 3, { aim: 1, sweep: true });
      gun(label, "walking", id, "right", hands, 2 * Motion.cycle(1.5) / 1.5, { speed: 1.5 }); gun(label, "crouched", id, "right", hands, 3, { crouch: 0.35, sweep: true });
      if (hands === 1) { gun(label, "in the left hand", id, "left", 1, 3, { sweep: true }); gun(label, "in both hands", id, "right", 2, 3, { sweep: true }); }
      const row = Guns[id], per = Number(row.round_ms) || 0, rounds = per ? 3 : 0, ms = per ? 3 * per : Number(row.reload_ms) || 2000;
      gun(label, "reloading", id, "right", hands, ms / 1000, { reload: ms, rounds });
      if (hands === 1) gun(label, "reloading in the left hand", id, "left", 1, ms / 1000, { reload: ms, rounds });
    }

    // ---- the hands at other work ----
    const work = (group, name, seconds, pose, o = {}) => { if (Handling) add(group, name, seconds, () => run({ state: { crouch: o.crouch || 0, speed: o.speed || 0 }, gun: (rig, a, s, t) => { pose(a, t); return null; } })); };
    const lob = (side, o = {}) => (a, t) => Handling.toss(rig, a, side, { pin: (t - 0.3) / 0.25, cock: (t - 0.55) / 0.2, swing: t < 1.2 ? null : (1000 * (t - 1.2)) / Handling.SWING_MS, ...o });
    work("Throwing", "A grenade", 1.8, lob("right")); work("Throwing", "A grenade, left hand", 1.8, lob("left"));
    work("Throwing", "A grenade, upward", 1.8, lob("right", { pitch: 0.7 })); work("Throwing", "A grenade, walking", 1.8, lob("right"), { speed: 1.5 }); work("Throwing", "A spear", 1.8, lob("right", { spear: true }));
    for (const [id, name] of [["torso", "the chest"], ["hips", "the hips"], ["upper-left-arm", "the left arm"], ["lower-right-arm", "the right forearm"], ["upper-left-leg", "the left thigh"], ["lower-right-leg", "the right shin"], ["head", "the head"]]) {
      const part = rig.parts.findIndex((p) => p.id === id), mid = middle(part);
      if (part >= 0) work("Tending", `Wrapping ${name}`, 1.8, (a, t) => Handling.tend(rig, a, part, mid, [true, true], 1000 * t, "wrap", t / 1.8, Math.min(1, t / 0.2)), { crouch: 0.35 });
    }

    // ---- on the ground ----
    const WAYS = ["forward", "back", "left", "right"], LYING = ["face down", "on the back", "on the left side", "on the right side"];
    const settled = (name, which, fall, state, seconds = 2) => add("On the ground", name, seconds, () => run({ settle: [which, fall], posture: () => which, state: { ...state } }));
    settled("Kneeling", 1); settled("Kneeling, moving", 1, 0, { speed: 0.6 }, 1.2);
    settled("Sitting", 2); settled("Sitting, moving", 2, 0, { speed: 0.6 }, 1.2);
    settled("Prone", 3, "forward"); settled("Crawling", 3, "forward", { speed: 0.6 }, 2.4);
    settled("On the back, scooting", 3, "back", { speed: 0.6 }, 2.4);
    settled("Crawling, legs lost", 3, "forward", { speed: 0.6, stand: [false, false] }, 2.4);
    WAYS.forEach((w, i) => settled(`Lying ${LYING[i]}`, 4, w));
    // a change of posture: settled in one, then to the next
    const change = (name, from, fall, to, span, toFall) => add("Falling and rising", name, span + 0.6, () => run({
      settle: [from, fall], posture: (t) => (t < 0.2 ? from : to), span, state: { fall: toFall },
    }));
    WAYS.forEach((w, i) => change(`Rising from ${LYING[i]}`, 4, w, 0, 1.4));
    change("Rising from a crawl", 3, "forward", 0, 1.4);
    change("Rising onto a knee", 4, "forward", 1, 1.2);
    change("The legs give way, to a crawl", 0, 0, 3, 0.9);
    change("Down onto a knee", 0, 0, 1, 0.35); change("Down to sitting", 0, 0, 2, 0.35);
    change("From a knee to a crawl", 1, 0, 3, 0.8);
    WAYS.forEach((w, i) => change(`Crumpling ${LYING[i]}`, 0, 0, 4, 0.5, w));
    // thrown: a limp body's ragdoll, off a standing pose, and rising from it
    const flat = { gravity: 9.81 };
    for (const [name, v] of [
      ["Goes limp where it stands", [0, 0, 0, 0, 0, 0]], ["Knocked back", [0, 1.5, 4, 0, 0, 0]], ["Knocked forward", [0, 0.5, -3.5, 0, 0, 0]],
      ["Knocked sideways", [4, 1, 0, 0, 0, 0]], ["Blown up and over", [1, 5, 4, 5, 1, 2]], ["Swept off its feet", [0, 0.5, 0, 6, 0, 0]],
    ]) add("Thrown (ragdoll)", name, 2.5, () => {
      const stand = run({ held: SWORD })(0), rd = Ragdoll.make(rig, rigid, metre / 2, stand.bones, { density: 1000, voxelM: metre });
      Ragdoll.start(rd, v);
      const env = { gravity: window.Move ? window.Move.C.sv_gravity : flat.gravity, place: window.Place.FLAT || window.Place.current() }, a = Rig.zero(rig);
      let first = true;
      return () => {
        if (!first) Ragdoll.step(rd, STEP, env);
        first = false;
        const P = Pieces.pose(rig, Ragdoll.pose(rd, null));
        for (const key in rig.joints) if (P.angles[key]) a[key].set(P.angles[key]);
        a.lift = 0; a.pitch = P.root.pitch; a.roll = P.root.roll;
        const root = { ...P.root, lift: 0 };
        return { bones: Rig.matrices(rig, root, a), angles: a, root, held: null };
      };
    });
    return { rig, skin, rest, set, rigid, hull, clips, metre, mm, arms };
  }

  // A clip from its start to its end: frames STEP apart.
  function record(clip) {
    const step = clip.make(), out = [];
    for (let t = 0; t <= clip.seconds + 1e-9; t += STEP) { const f = step(t); out.push({ bones: Float32Array.from(f.bones), held: f.held && { ...f.held }, look: f.look, root: { ...f.root, pos: f.root.pos.slice() } }); }
    return out;
  }

  // ---- how far a body stands in itself ----
  // Every voxel of one part is put in another part's frame and looked up
  // among its voxels: those that land in one are inside it. Near a joint
  // the two parts meet by right, so voxels within `SPARE` of a joint they
  // share are left out. `inside(bones)` → { count, deep (mm: the deepest
  // voxel's way out, in steps of a voxel), pairs: { "a > b": [count, deep] },
  // hit (a Set of voxel indices) }.
  const SPARE = { waist: 0.2, neck: 0.12, head: 0.12, shoulder: 0.13, elbow: 0.09, wrist: 0.08, knuckles: 0.08, hip: 0.2, knee: 0.13, ankle: 0.12 };
  function insides(B) {
    const { rig, rigid, metre } = B, n = rig.bones.length;
    const own = rig.bones.map(() => []);
    for (let i = 0; i < rigid.count; i++) own[rigid.bone[i]].push(i);
    // each bone's voxels as a dense grid of how deep each lies (1: the skin)
    const grids = own.map((list) => {
      if (!list.length) return null;
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], cell = (i, k) => Math.round(rigid.local[3 * i + k] / metre);
      for (const i of list) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], cell(i, k)); hi[k] = Math.max(hi[k], cell(i, k)); }
      for (let k = 0; k < 3; k++) { lo[k]--; hi[k]++; }
      const d = [0, 1, 2].map((k) => hi[k] - lo[k] + 1), g = new Uint8Array(d[0] * d[1] * d[2]);
      const at = (x, y, z) => x - lo[0] + d[0] * (y - lo[1] + d[1] * (z - lo[2]));
      for (const i of list) g[at(cell(i, 0), cell(i, 1), cell(i, 2))] = 255;
      const near = [1, -1, d[0], -d[0], d[0] * d[1], -d[0] * d[1]];
      let front = [];
      for (let c = 0; c < g.length; c++) if (g[c] && near.some((s) => !g[c + s])) { front.push(c); }
      for (const c of front) g[c] = 1;
      for (let q = 2; front.length; q++) { const next = []; for (const c of front) for (const s of near) if (g[c + s] === 255) { g[c + s] = q; next.push(c + s); } front = next; }
      return { lo, hi, d, g };
    });
    // the joints two bones share: where, in the child's frame, and how near is by right
    const pivots = rig.bones.map((b) => ({ parent: b.parent, at: b.knee || [0, 0, 0], spare: b.joint ? SPARE[rig.joints[b.joint].type] : 0 }));
    const names = rig.bones.map((b) => b.id);
    // (not told apart: the trunk's own pieces, a hand and its fingers)
    const near = (a, b) => {
      const T = new Set(["neck", "torso", "hips"]), A = names[a], C = names[b];
      return (T.has(A) && T.has(C)) || (/hand|fingers/.test(A) && /hand|fingers/.test(C) && A.split("-")[0] === C.split("-")[0]) || (A === "head" && C === "neck") || (A === "neck" && C === "head");
    };
    const point = (m, o, p) => [0, 1, 2].map((r) => m[o + r] * p[0] + m[o + 4 + r] * p[1] + m[o + 8 + r] * p[2] + m[o + 12 + r]);
    function between(bones, a, b, share, hit, first) {
      const g = grids[b], oa = 16 * a, ob = 16 * b;
      // M = inverse(b) · a (both turns)
      const R = new Float64Array(9), t = [0, 0, 0], dx = [0, 1, 2].map((r) => bones[oa + 12 + r] - bones[ob + 12 + r]);
      for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) R[3 * r + c] = bones[ob + 4 * r] * bones[oa + 4 * c] + bones[ob + 4 * r + 1] * bones[oa + 4 * c + 1] + bones[ob + 4 * r + 2] * bones[oa + 4 * c + 2]; t[r] = bones[ob + 4 * r] * dx[0] + bones[ob + 4 * r + 1] * dx[1] + bones[ob + 4 * r + 2] * dx[2]; }
      let count = 0, deep = 0;
      for (const i of own[a]) {
        const x = rigid.local[3 * i], y = rigid.local[3 * i + 1], z = rigid.local[3 * i + 2];
        const cx = Math.round((R[0] * x + R[1] * y + R[2] * z + t[0]) / metre), cy = Math.round((R[3] * x + R[4] * y + R[5] * z + t[1]) / metre), cz = Math.round((R[6] * x + R[7] * y + R[8] * z + t[2]) / metre);
        if (cx <= g.lo[0] || cx >= g.hi[0] || cy <= g.lo[1] || cy >= g.hi[1] || cz <= g.lo[2] || cz >= g.hi[2]) continue;
        const v = g.g[cx - g.lo[0] + g.d[0] * (cy - g.lo[1] + g.d[1] * (cz - g.lo[2]))];
        if (!v) continue;
        if (share) { const w = point(bones, oa, [x, y, z]); if (Math.hypot(w[0] - share.at[0], w[1] - share.at[1], w[2] - share.at[2]) < share.spare) continue; }
        count++; deep = Math.max(deep, v);
        if (hit) hit.add(i);
      }
      void first;
      return [count, deep];
    }
    const mids = grids.map((g) => (g ? { at: [0, 1, 2].map((k) => ((g.lo[k] + g.hi[k]) / 2) * metre), r: (Math.hypot(...g.d) / 2) * metre } : null));
    return (bones, wantHit) => {
      const out = { count: 0, deep: 0, pairs: {}, hit: wantHit ? new Set() : null };
      const c = mids.map((m, i) => m && point(bones, 16 * i, m.at));
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
        if (!grids[a] || !grids[b] || near(a, b)) continue;
        if (Math.hypot(c[a][0] - c[b][0], c[a][1] - c[b][1], c[a][2] - c[b][2]) > mids[a].r + mids[b].r) continue;
        let share = null;
        for (const [k, p] of [[a, b], [b, a]]) if (pivots[k].parent === p) share = { at: point(bones, 16 * k, pivots[k].at), spare: pivots[k].spare };
        const x = between(bones, a, b, share, out.hit), y = between(bones, b, a, share, out.hit);
        const k = Math.max(x[0], y[0]), d = Math.min(x[1], y[1]) * B.mm;
        if (!k) continue;
        out.count += k; out.deep = Math.max(out.deep, d);
        out.pairs[`${names[a]} > ${names[b]}`] = [k, d];
      }
      return out;
    };
  }
  // The held weapon in the body: its line sampled each centimetre from its
  // base to its tip, looked up among every part's voxels but the arms that
  // hold it. → { count (centimetres inside), parts }
  function pierced(B) {
    const { rig, rigid, metre } = B, cells = rig.bones.map(() => new Set()), key = (x, y, z) => (x + 64) * 65536 + (y + 64) * 256 + z + 64;
    for (let i = 0; i < rigid.count; i++) cells[rigid.bone[i]].add(key(...[0, 1, 2].map((k) => Math.round(rigid.local[3 * i + k] / metre))));
    const gunAt = (bones, item) => {
      const m = new Float32Array(16);
      window.Gun.matrix(rig, bones, item.gun, metre, m);
      return window.Weapons.model(item.row, B.mm, item.id).map((c) => [0, 1, 2].map((r) => m[12 + r] + (m[r] * c.x + m[4 + r] * c.y + m[8 + r] * c.z) * metre));
    };
    return (bones, item) => {
      const out = { count: 0, parts: {} };
      if (!item || !item.row || !item.row.length_mm) return out;
      if (item.gun) {
        // (a gun: its cells inside the trunk, the head or a leg)
        const g = gunAt(bones, item);
        for (const p of g) for (let b = 0; b < rig.bones.length; b++) {
          if (!cells[b].size || /arm|hand|fingers/.test(rig.bones[b].id)) continue;
          const o = 16 * b, d = [0, 1, 2].map((k) => p[k] - bones[o + 12 + k]);
          if (cells[b].has(key(...[0, 1, 2].map((k) => Math.round((bones[o + 4 * k] * d[0] + bones[o + 4 * k + 1] * d[1] + bones[o + 4 * k + 2] * d[2]) / metre))))) { out.count++; out.parts[rig.bones[b].id] = (out.parts[rig.bones[b].id] || 0) + 1; break; }
        }
        return out;
      }
      const l = window.Attack.blade(rig, bones, item.row, item.hand), n = Math.ceil(Math.hypot(...[0, 1, 2].map((k) => l.tip[k] - l.base[k])) / 0.01);
      for (let i = 0; i <= n; i++) {
        const p = [0, 1, 2].map((k) => l.base[k] + ((l.tip[k] - l.base[k]) * i) / n);
        for (let b = 0; b < rig.bones.length; b++) {
          if (!cells[b].size || /hand|fingers/.test(rig.bones[b].id)) continue;
          const o = 16 * b, d = [0, 1, 2].map((k) => p[k] - bones[o + 12 + k]);
          const q = [0, 1, 2].map((k) => Math.round((bones[o + 4 * k] * d[0] + bones[o + 4 * k + 1] * d[1] + bones[o + 4 * k + 2] * d[2]) / metre));
          if (cells[b].has(key(...q))) { out.count++; out.parts[rig.bones[b].id] = (out.parts[rig.bones[b].id] || 0) + 1; }
        }
      }
      return out;
    };
  }
  return { make, record, insides, pierced, STEP, ME };
})();
