// The overhead view's swing aimed at a hovered part, end to end: the aim
// built by the helpers main.js calls (Overhead.beginSwing, heldAim), the
// swing's path (Attack.path) and the strike line (Cut.request); a change
// of view while a swing is held; and what picking costs against the real
// clone and pieces.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "overhead.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "hud.js", "voxels.js", "net.js"]);
const { Mat, Overhead, Rig, Motion, Attack, Cut, Voxels } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const DEG = Math.PI / 180;

// The `arms` rows as the server seeds them (game/src/arms.rs).
const zone = (from_mm, to_mm, contact, h, a, f = {}) => ({ from_mm, to_mm, contact, half_thickness_mm: h, contact_area: a, pointed: false, soft: false, spikes: 0, ...f });
const row = (grip_mm, length_mm, hands, zones) => ({ grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area, blade_mm: length_mm, length_mm, hands, zones });
const ROWS = {
  broadsword: row(120, 900, 1, [zone(0, 900, "edged", 2, 45)]),
  mace: row(120, 700, 1, [zone(0, 520, "blunt", 12, 10), zone(520, 700, "blunt", 55, 60)]),
  spear: row(800, 1600, 2, [zone(0, 1300, "blunt", 15, 20), zone(1300, 1600, "piercing", 6, 4, { pointed: true })]),
  dagger: row(100, 280, 1, [zone(0, 280, "edged", 2, 25, { pointed: true })]),
  gloves: row(0, 110, 2, [zone(0, 110, "blunt", 42, 300, { soft: true })]),
};
const DEF = { windup_ms: 180, active_ms: 160, recover_ms: 260 };
const HOLD = { chargeMs: 600, quicken: 0.3 };
const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
const base = Motion.angles(rig, standing);
const FEET = [0.7, 0, -3];

// A swing begun as main.js's makeSwing begins it (Overhead.beginSwing),
// in the view `state` (Overhead.swingPitch's; its feet FEET's height
// unless it says).
const makeSwing = (state, weapon, kind, variant, t0) =>
  Overhead.beginSwing({ def: DEF, row: ROWS[weapon], weapon }, kind, variant, t0, HOLD, { feet: FEET[1], ...state }, rig);
// The strike line that swing sends, held `heldMs` past its windup and
// meeting a body at `u` of its active stage, the body turned to `yaw`
// (playerPose.yaw: in first person input.yaw, in overhead the body's own).
function strikeOf(state, yaw, weapon, kind, variant) {
  const t0 = 1000, s = makeSwing(state, weapon, kind, variant, t0);
  Attack.release(s, t0 + s.windup + 240);
  const root = { pos: FEET, yaw }, u = 0.3;
  const samples = Attack.path(rig, root, base, s.row, s, u, 9);
  return Cut.request(1, weapon, kind, s.variant, 0.5, Attack.charge(s, t0 + 2000), (1 - u) * s.active, samples, [{ body: 2, at: [0.7, 0, -4.5, 0, 0, 0, 1] }]);
}

// The height each style's swing aimed with `pitch` aims at, forward (not
// through Attack.aimPitch): the slash's measured pass (exact at the
// pitches its table is made at, every 0.05 rad from −1.2), the point's
// and the fist's spots, and the other blade swings' aim line.
const P = 0.15; // the first-person camera's pitch: one of the slash table's pitches
const forwardHeight = (s, pitch) => {
  if (s.style === "blade" && Attack._internals.MEASURED.has(s.variant)) return Attack._internals.slashCrossing(rig, s.row, s, pitch);
  if (s.style === "spear" || s.style === "dagger") return Attack._internals.strokeSpot(s.style, s.row, "light", 0, s.variant, pitch)[1];
  if (s.style === "fists") return Attack.fistSpot(rig, { ...s, aim: { ...s.aim, pitch } })[1];
  return 1.3 + 1.5 * Math.tan(s.variant === "chop" ? Math.max(-20 * DEG, Math.min(20 * DEG, pitch)) : pitch);
};

test("the same swing from first person and from overhead sends the same strike line", () => {
  const cases = [["broadsword", "light", "slash"], ["broadsword", "heavy", "chop"], ["broadsword", "light", "stab"], ["mace", "light", "slash"], ["mace", "heavy", "sweep"], ["spear", "light", "thrust"], ["dagger", "light", "stab"], ["gloves", "light", "jab"]];
  for (const [weapon, kind, variant] of cases) {
    // the overhead hover's height: where that style's swing aimed with P goes
    const h = forwardHeight(makeSwing({ over: false, pitch: 0 }, weapon, kind, variant, 0), P);
    // first person: input.yaw 0.4 (the body's yaw there), input.pitch P
    const first = strikeOf({ over: false, pitch: P }, 0.4, weapon, kind, variant);
    // overhead: playerPose.yaw 0.4, the hovered part's middle h above the feet
    const over = strikeOf({ over: true, pitch: -0.9, hover: { body: 2, part: 3, centre: [0.5, FEET[1] + h, -4.2] }, feet: FEET[1] }, 0.4, weapon, kind, variant);
    assert.equal(over, first, `${weapon} ${kind} ${variant}`);
    // (and the aim mattered: level is another line)
    assert.notEqual(strikeOf({ over: false, pitch: 0 }, 0.4, weapon, kind, variant), first, `${weapon} ${variant}: the aim is in the line`);
  }
});

// Review focus 3: V while a swing is held: it finishes with the aim it had,
// and letting the button go still strikes. Each frame as main.js's
// stepSwing runs it (Overhead.heldAim, then Attack.step).
function frame(view, swing, down, t, state) {
  const aimed = Overhead.heldAim(swing, { feet: 0, ...state, over: view === "over" }, down, rig);
  return Attack.step({ swing, early: null }, {
    pressed: null, down: () => down, cancel: false, height: aimed.height, pitch: aimed.pitch,
  }, t, () => null).swing;
}

test("a change of view while a swing is held keeps its aim, and letting go strikes", () => {
  const hover = (y) => ({ body: 2, part: 3, centre: [0.5, y, -4.2] });
  // begun overhead, aimed at a head; the hover moves while it is held: it follows
  let state = { over: true, pitch: 0, hover: hover(1.7), feet: 0 };
  let s = makeSwing(state, "broadsword", "heavy", "slash", 0);
  const atHead = s.aim.pitch;
  s = frame("over", s, true, 300, { ...state, hover: hover(0.8) });
  const atThigh = s.aim.pitch;
  assert.ok(atThigh < atHead - 0.3, "it followed the hover while held overhead");
  // V: first person, the camera's pitch elsewhere: the aim stays
  s = frame("first", s, true, 400, { over: false, pitch: 0.4 });
  assert.equal(s.aim.pitch, atThigh, "kept through the change of view");
  assert.ok(s.held, "still charging");
  s = frame("first", s, false, 500, { over: false, pitch: 0.4 });
  assert.ok(s && !s.held && s.charge > 0, "let go: it strikes, charged");
  assert.equal(s.aim.pitch, atThigh, "with the aim it had");
  // and the other way: begun in first person, V into overhead
  let f = makeSwing({ over: false, pitch: -0.2 }, "broadsword", "light", "stab", 0);
  f = frame("first", f, true, 300, { over: false, pitch: 0.1 });
  assert.equal(f.aim.pitch, 0.1, "follows the camera in first person");
  f = frame("over", f, true, 400, { over: true, pitch: 0, hover: hover(1.9), feet: 0 });
  assert.equal(f.aim.pitch, 0.1, "kept in overhead");
  f = frame("over", f, false, 450, { over: true, pitch: 0, hover: null, feet: 0 });
  assert.ok(f && !f.held, "let go: released, no stuck charge");
  assert.equal(f.aim.pitch, 0.1);
  // a swing let go in its own view keeps its aim too (the hover moving after)
  let g = makeSwing({ over: true, pitch: 0, hover: hover(1.2), feet: 0 }, "broadsword", "light", "slash", 0);
  g = frame("over", g, false, 300, { over: true, pitch: 0, hover: hover(1.2), feet: 0 });
  const kept = g.aim.pitch;
  g = frame("over", g, false, 350, { over: true, pitch: 0, hover: hover(0.5), feet: 0 });
  assert.equal(g.aim.pitch, kept, "released: the aim no longer follows");
  assert.equal(Overhead.keepsAim(null, true), false);
});

test("the swing's start and each held frame carry the feet's height and the view's pitch", () => {
  const hover = { body: 2, part: 3, centre: [0.5, 0.4 + 1.3, -4.2] };
  const over = { over: true, pitch: 0.7, hover, feet: 0.4 }, first = { over: false, pitch: 0.7, hover, feet: 0.4 };
  const a = makeSwing(over, "broadsword", "light", "stab", 0), b = makeSwing(first, "broadsword", "light", "stab", 0);
  assert.equal(a.aim.height, 0.4, "begun on a step: its height");
  assert.equal(a.aimedOver, true);
  assert.equal(b.aimedOver, false);
  assert.ok(Math.abs(a.aim.pitch) < 0.01, `overhead: the hover's middle 1.3 m above the feet, level: ${a.aim.pitch}`);
  assert.equal(b.aim.pitch, 0.7, "first person: the camera's");
  assert.deepEqual(Overhead.heldAim(b, first, true, rig), { height: 0.4, pitch: 0.7 }, "first person: step follows the camera");
  a.aim.pitch = 0.5;
  assert.deepEqual(Overhead.heldAim(a, over, false, rig), { height: 0.4, pitch: undefined }, "overhead, button up: the aim left alone");
  assert.equal(a.aim.pitch, 0.5);
  Overhead.heldAim(a, over, true, rig);
  assert.ok(Math.abs(a.aim.pitch) < 0.01, "overhead, button down: aimed at the hover again");
  assert.deepEqual(Overhead.heldAim(null, over, false, rig), { height: 0.4, pitch: undefined }, "no swing");
});

// Review focus 4 (cost): the parts are made afresh every overhead frame
// from the placed voxels, not cached; with the real clone and 20 pieces,
// making them and picking stays well under a millisecond.
function fixtureClone() {
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = window.Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return set;
}

test("picking from the clone and 20 pieces costs well under a millisecond a frame", (t) => {
  const skin = Rig.skin(rig, fixture.voxel_mm), metres = fixture.voxel_mm / 1000;
  const set = fixtureClone(), voxels = Array.from(set.voxels.values());
  const placed = (id, s, vs, root) => { const r = Cut.rigid(s, skin, metres); Cut.place(r, Rig.matrices(rig, root, Rig.zero(rig))); return { id, rigid: r, voxels: vs }; };
  const bodies = [placed(2, set, voxels, { pos: [0, 0, -5], yaw: 0 })];
  // 20 pieces: each a slice of the clone's voxels, laid about the floor
  for (let i = 0; i < 20; i++) {
    const part = Voxels.create(), mine = voxels.filter((_, k) => k % 20 === i).slice(0, 400);
    for (const v of mine) Voxels.put(part, v.part, v.x, v.y, v.z, v.tissue, v.state);
    bodies.push(placed(1000 + i, part, Array.from(part.voxels.values()), { pos: [-3 + (i % 5) * 1.5, -0.8, -2 - Math.floor(i / 5)], yaw: i }));
  }
  const count = bodies.reduce((n, b) => n + b.rigid.count, 0);
  const focus = [0, 1, -3], vp = Mat.multiply(Mat.perspective(30 * DEG, 16 / 9, 1, 200), Mat.lookAt(Overhead.eye(focus, Overhead.DEFAULTS), focus, [0, 1, 0]));
  const head = Overhead.parts(bodies).find((p) => p.body === 2 && p.part === rig.parts.findIndex((q) => q.id === "head"));
  const cursor = { ...window.Hud.project(head.centre, vp, 1280, 720), known: true };
  let got = null;
  for (let i = 0; i < 20; i++) got = Overhead.pick(cursor, Overhead.parts(bodies), vp, 1280, 720, 12); // warm up
  const batches = [];
  for (let b = 0; b < 8; b++) {
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) got = Overhead.pick(cursor, Overhead.parts(bodies), vp, 1280, 720, 12);
    batches.push((performance.now() - t0) / 20);
  }
  const ms = Math.min(...batches);
  t.diagnostic(`parts + pick over ${count} voxels (the clone ${bodies[0].rigid.count}, 20 pieces): ${ms.toFixed(3)} ms a frame (slowest batch ${Math.max(...batches).toFixed(3)})`);
  assert.equal(got.body, 2);
  assert.equal(got.part, head.part, "the head is picked");
  assert.ok(ms < 0.5, `${ms.toFixed(3)} ms`);
});

test("a_crouched_swing_still_aims_at_the_hovered_height", () => {
  // crouched (state.drop, main.js's aimState), the hovered height is asked
  // for the drop higher (Crouch.aimHeight), so the swing from the lowered
  // body still reaches it: as begun, and as each held frame aims it again
  const DROP = 0.3, crouched = Motion.angles(rig, { ...standing, crouch: DROP });
  const root = { pos: [0, 0, 0], yaw: 0 };
  // the slash's real pass AIM_DIST (1 m) ahead from the crouched body
  const slashPass = (s) => {
    let best = { miss: Infinity, h: NaN };
    for (const q of Attack.path(rig, root, crouched, s.row, s, 0, 200)) {
      const a = [-q.base[0], q.base[1], -q.base[2]], b = [-q.tip[0], q.tip[1], -q.tip[2]], dx = b[0] - a[0], dz = b[2] - a[2], l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, (-a[0] * dx + (1 - a[2]) * dz) / l2)) : 0;
      const miss = Math.hypot(a[0] + t * dx, a[2] + t * dz - 1);
      if (miss < best.miss) best = { miss, h: a[1] + t * (b[1] - a[1]) };
    }
    return best.h;
  };
  // (a crouched swing is the standing one the drop lower: attack.test's
  // a_crouched_swing_comes_from_the_lower_shoulder)
  const reached = (s) => (s.style === "blade" ? slashPass(s) : forwardHeight(s, s.aim.pitch) - DROP);
  const cases = [["broadsword", "slash", 0.7, 0.025], ["broadsword", "slash", 1.1, 0.025], ["spear", "thrust", 0.7, 0.025], ["dagger", "stab", 0.6, 0.025], ["gloves", "jab", 1.0, 0.06]];
  const report = [];
  for (const [weapon, variant, h, within] of cases) {
    const hover = { body: 2, part: 3, centre: [0.5, FEET[1] + h, -4.2] };
    const state = { over: true, pitch: 0, hover, feet: FEET[1], drop: DROP };
    const s = makeSwing(state, weapon, "light", variant, 0);
    const got = reached(s);
    assert.ok(Math.abs(got - h) <= within, `${weapon} ${variant} crouched at ${h} m: reaches ${got.toFixed(3)} m`);
    // the drop asked for: the pitch is the standing one for h + drop
    assert.equal(s.aim.pitch, Overhead.swingPitch({ ...state, drop: 0, hover: { ...hover, centre: [0.5, FEET[1] + h + DROP, -4.2] } }, s, s.row, rig));
    // held, the hover moved: aimed again with the drop
    const held = makeSwing(state, weapon, "heavy", variant, 0);
    Overhead.heldAim(held, { ...state, hover: { ...hover, centre: [0.5, FEET[1] + h + 0.1, -4.2] } }, true, rig);
    const again = reached(held);
    assert.ok(Math.abs(again - (h + 0.1)) <= within, `${weapon} ${variant} held, crouched at ${h + 0.1} m: reaches ${again.toFixed(3)} m`);
    report.push(`${weapon} ${variant} ${h}→${got.toFixed(3)}`);
  }
  // standing (no drop, or 0) is as before
  const plain = { over: true, pitch: 0, hover: { body: 2, part: 3, centre: [0.5, 1.2, -4.2] }, feet: 0 };
  const a = makeSwing(plain, "broadsword", "light", "slash", 0), b = makeSwing({ ...plain, drop: 0 }, "broadsword", "light", "slash", 0);
  assert.equal(a.aim.pitch, b.aim.pitch);
  // first and third person: the camera's pitch, crouched or not
  assert.equal(Overhead.swingPitch({ over: false, pitch: 0.3, drop: DROP }, a, a.row, rig), 0.3);
  console.log(`# crouched ${DROP} m, overhead aim at the hovered height (asked → reached): ${report.join(", ")}`);
});
