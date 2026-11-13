import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";
import { serverCos } from "../tools/swing-metrics.mjs";

// A thrust or a punch starts outside the skin (Cut.fromSkin), a punch
// carries through (Attack.carryThrough), and the reticle says when only the
// shaft can touch (Cut.tooClose) or a punch would land too late.

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "cut.js", "weapons.js", "hud.js"]);
const { Rig, Motion, Attack, Cut, Hud } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const VOXEL_MM = fixture.voxel_mm, V = VOXEL_MM / 1000;

const zone = (from_mm, to_mm, contact, half_thickness_mm, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area: 100, pointed: false, soft: false, spikes: 0, ...flags,
});
const row = (grip_mm, length_mm, hands, zones) => ({ grip_mm, blade_mm: length_mm, length_mm, hands, zones });
// the spear held a third of the way up (game/src/arms.rs): its base the
// rear hand, 1600 mm ahead (the head from 1300)
const SPEAR = row(800, 1600, 2, [zone(0, 1300, "blunt", 15), zone(1300, 1600, "piercing", 6, { pointed: true })]);
const SPEAR_TS = [1300 / 1600, 0.9, 0.95, 1]; // (the head, where the server judges the point)
const DAGGER = row(100, 280, 1, [zone(0, 280, "edged", 2, { pointed: true })]);
const GLOVES = row(0, 110, 2, [zone(0, 110, "blunt", 42, { soft: true })]);
const DEF = { windup_ms: 220, active_ms: 180, recover_ms: 300 };

// standing at the origin facing −z
const root = { pos: [0, 0, 0], yaw: 0 };
const base = Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
const swingOf = (weapon, kind, variant, pitch = 0) => Attack.wield(Attack.start(DEF, kind, variant, 0, { pitch, height: 0 }), weapon);
const pathOf = (weapon, swing, u = 0, n = 12) => Attack.path(rig, root, base, weapon, swing, u, n);

// A slab of voxels across the way ahead, its front row of centres `front`
// metres ahead (z = −front), `deep` metres deep, x and y as given.
function slab(front, deep = 0.3, x = [-0.3, 0.3], y = [0.6, 1.9]) {
  const pts = [];
  for (let px = x[0]; px <= x[1] + 1e-9; px += V) for (let py = y[0]; py <= y[1] + 1e-9; py += V) for (let d = 0; d <= deep + 1e-9; d += V) pts.push(px, py, -(front + d));
  return { count: pts.length / 3, world: Float64Array.from(pts) };
}

test("a_spear_thrust_begun_inside_starts_outside_the_skin", () => {
  const reach = Cut.reach(SPEAR, VOXEL_MM, true), head = reach.zones.length - 1;
  for (const kind of ["light", "heavy"]) for (const pitch of [-0.2, 0, 0.2]) {
    const what = `${kind} pitch ${pitch}`;
    // a body whose surface is 0.1 m short of where the point is when the
    // active stage starts: the point begins inside it
    const stroke = pathOf(SPEAR, swingOf(SPEAR, kind, "thrust", pitch));
    const body = slab(-stroke[0].tip[2] - 0.1, 0.3, [-0.4, 0.4], [0.2, 2.2]);
    assert.ok(Cut.preview([stroke[0]], body, reach, 1, head).first >= 0, `${what}: the point begins inside`);
    const sent = Cut.fromSkin(stroke, [body], reach);
    assert.equal(sent.length, stroke.length + 1, `${what}: one sample put before`);
    assert.deepEqual(sent.slice(1), stroke, `${what}: the rest is the real thrust`);
    // the first sample's point is outside: its head meets nothing, and the
    // point is at least the margin short of the grown surface
    assert.equal(Cut.preview([sent[0]], body, reach, 1, head).first, -1, `${what}: the first sample is outside`);
    // ... by the margin: brought forward along the shaft by a little less,
    // its head still meets nothing
    const unitAx = sent[0].tip.map((v, k) => v - sent[0].base[k]), l = Math.hypot(...unitAx), fwd = Cut.SKIN_MARGIN - 0.002;
    const nearer = { base: sent[0].base.map((v, k) => v + (unitAx[k] / l) * fwd), tip: sent[0].tip.map((v, k) => v + (unitAx[k] / l) * fwd) };
    assert.equal(Cut.preview([nearer], body, reach, 1, head).first, -1, `${what}: the point the margin outside`);
    // the point moved straight back along the shaft
    const ax = stroke[0].tip.map((v, k) => v - stroke[0].base[k]), back = stroke[0].tip.map((v, k) => v - sent[0].tip[k]);
    const cos = (ax[0] * back[0] + ax[1] * back[1] + ax[2] * back[2]) / Math.hypot(...ax) / Math.hypot(...back);
    assert.ok(cos > 0.9999, `${what}: backed along the shaft (${cos})`);
    // first contact comes after the first sample
    const m = Cut.preview(sent, body, reach);
    assert.ok(m.first >= 0 && m.firstAt > 0, `${what}: first contact at ${m.firstAt}`);
    // the server still judges every step a thrust
    const c = serverCos(sent, SPEAR_TS);
    assert.ok(c >= 0.9, `${what}: least cosine ${c.toFixed(3)}`);
  }
  // a path whose point is outside to begin with is sent as it is
  const far = pathOf(SPEAR, swingOf(SPEAR, "light", "thrust"));
  assert.equal(Cut.fromSkin(far, [slab(-far[0].tip[2] + 0.2)], reach), far);
});

test("a_dagger_stab_and_a_punch_begun_inside_start_outside_too", () => {
  for (const [weapon, kind, variant] of [[DAGGER, "heavy", "stab"], [GLOVES, "heavy", "jab"], [GLOVES, "light", "jab"]]) {
    const swing = swingOf(weapon, kind, variant), stroke = pathOf(weapon, swing), reach = Cut.reach(weapon, VOXEL_MM, Attack.drivesIn(swing, weapon));
    assert.equal(Attack.drivesIn(swing, weapon), true, `${swing.variant}: drives in`);
    // the body's surface 3 cm behind where the tip begins
    const tip = stroke[0].tip, body = slab(-tip[2] - 0.03, 0.3, [tip[0] - 0.3, tip[0] + 0.3], [tip[1] - 0.3, tip[1] + 0.3]);
    const sent = Cut.fromSkin(stroke, [body], reach);
    assert.equal(sent.length, stroke.length + 1, `${swing.variant}: one sample before`);
    assert.equal(Cut.preview([sent[0]], body, reach).first, -1, `${swing.variant}: outside`);
    assert.ok(Cut.preview(sent, body, reach).firstAt > 0);
  }
  // every dagger stab does (the dagger only stabs); a sword stab and a
  // mace swing do not
  const mace = row(120, 700, 1, [zone(0, 520, "blunt", 12), zone(520, 700, "blunt", 45)]);
  for (const v of ["stab", "lunge", "draw-stab", "hook-stab-left", "hook-stab-right", "plunge"]) assert.equal(Attack.drivesIn(swingOf(DAGGER, "light", v), DAGGER), true, v);
  assert.equal(Attack.drivesIn(swingOf(mace, "heavy", "stab"), mace), false);
  assert.equal(Attack.drivesIn(swingOf(row(120, 900, 1, [zone(0, 900, "edged", 2)]), "heavy", "stab"), row(120, 900, 1, [zone(0, 900, "edged", 2)])), false);
});

test("only_the_shaft_in_reach_dims_the_reticle", () => {
  const reach = Cut.reach(SPEAR, VOXEL_MM, true), samples = pathOf(SPEAR, swingOf(SPEAR, "light", "thrust"), 0, 16);
  // a body 0.3 m deep, ending 0.45 m short of where the point starts
  // (behind the head, 0.3 m long): the head runs on past it, only the
  // shaft crosses it
  const from = -samples[0].tip[2], to = -samples[samples.length - 1].tip[2];
  const close = slab(from - 0.75, 0.3);
  assert.ok(Cut.preview(samples, close, reach).first >= 0, "the shaft meets it");
  assert.equal(Cut.tooClose(samples, [close], reach), true);
  // a body the point reaches before the stroke ends: the point meets it
  assert.equal(Cut.tooClose(samples, [slab(to - 0.15)], reach), false);
  // nothing in the way, or a weapon of one zone: never too close
  assert.equal(Cut.tooClose(samples, [slab(5)], reach), false);
  assert.equal(Cut.tooClose(pathOf(DAGGER, swingOf(DAGGER, "light", "stab")), [slab(0.2, 0.5)], Cut.reach(DAGGER, VOXEL_MM)), false);
  // drawn thin and dim, a "too close", no contact ring and no head disc
  const calls = [];
  const ctx = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : (...a) => calls.push([k, ...a])),
    set: (o, k, v) => { o[k] = v; calls.push(["set", k, v]); return true; },
  });
  const points = [{ x: 100, y: 100 }, { x: 160, y: 120 }, { x: 220, y: 140 }];
  Hud.draw(ctx, { width: 400, height: 300, points, lines: [], reach: true, contact: { x: 200, y: 130 }, head: { x: 220, y: 140, r: 10 }, close: true });
  const widths = calls.filter((c) => c[0] === "set" && c[1] === "lineWidth").map((c) => c[2]);
  assert.ok(widths.includes(0.75) && !widths.includes(4), `thin, no contact ring (${widths})`);
  assert.ok(calls.some((c) => c[0] === "fillText" && c[1] === "too close"));
  assert.ok(!calls.some((c) => c[0] === "arc" && c[3] === 10), "no head disc");
});

test("a_punch_carries_through_past_its_stroke", () => {
  const reach = Cut.reach(GLOVES, VOXEL_MM);
  const swing = swingOf(GLOVES, "heavy", "jab");
  assert.equal(swing.variant, "cross");
  // a body placed so that the cross first touches at 95 % of its stroke
  const fine = pathOf(GLOVES, swing, 0, 101);
  const touchAt = (front) => Cut.preview(fine, slab(front, 0.3, [-0.5, 0.5], [0.4, 2]), reach, 1).firstAt / 100;
  let lo = 0.2, hi = 1.5; // touch late (far) .. early (near)
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (touchAt(m) > 0.95 || touchAt(m) === Infinity) hi = m; else lo = m; }
  const front = lo, u = touchAt(front);
  assert.ok(Math.abs(u - 0.95) < 0.02, `touches at ${u}`);
  const body = slab(front, 0.3, [-0.5, 0.5], [0.4, 2]);
  const toward = Attack.endTravel(rig, root, base, GLOVES, swing), stroke = pathOf(GLOVES, swing, u, 12), sent = Attack.carryThrough(stroke, GLOVES, toward);
  assert.equal(sent.length, stroke.length + 3, "three samples more");
  assert.deepEqual(sent.slice(0, stroke.length), stroke, "the stroke itself unchanged");
  const at = Cut.preview(sent, body, reach).firstAt;
  assert.ok(Cut.travelAfter(sent, at) >= Attack.CARRY - 1e-9, `${Cut.travelAfter(sent, at).toFixed(3)} m after the first touch`);
  assert.ok(Cut.travelAfter(stroke, Cut.preview(stroke, body, reach).firstAt) < 0.05, "the stroke alone had little left");
  // the carry goes on the way the fist was going at the end of its stroke
  const n = stroke.length, a = toward, b = sent[sent.length - 1].tip.map((v, k) => v - stroke[n - 1].tip[k]);
  assert.ok((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b) > 0.9999);
  // other weapons carry nothing
  const sp = pathOf(SPEAR, swingOf(SPEAR, "light", "thrust"));
  assert.equal(Attack.carryThrough(sp, SPEAR), sp);
});

test("travel_after_counts_the_tip_from_a_fraction", () => {
  const s = [0, 0.1, 0.3, 0.6].map((z) => ({ base: [0, 0, 0], tip: [0, 0, z] }));
  assert.ok(Math.abs(Cut.travelAfter(s, 0) - 0.6) < 1e-12);
  assert.ok(Math.abs(Cut.travelAfter(s, 1.5) - 0.4) < 1e-12);
  assert.equal(Cut.travelAfter(s, 3), 0);
  assert.equal(Cut.travelAfter(s, Infinity), 0);
  assert.ok(Math.abs(Cut.stopAt(-0.1, 500, 0, 1.3) - 0.6) < 1e-12, "stopAt over a path with samples added");
});

test("the_last_stretch_of_the_active_stage_is_tested", () => {
  // the active stage ended between frames: a body met only between the
  // last active blade (u 0.9) and the blade at u 1 gives its u; nothing,
  // or the sword's reach, gives −1
  const reach = Cut.reach(GLOVES, VOXEL_MM, true), swing = swingOf(GLOVES, "heavy", "jab");
  const prev = pathOf(GLOVES, swing, 0.9, 1)[0], end = pathOf(GLOVES, swing, 1, 1)[0];
  // (the slab's front 10 mm inside the fist's grown reach at u 1)
  const tip = end.tip, g = reach.zones[0].g, body = slab(-tip[2] + g - 0.01, 0.2, [tip[0] - 0.3, tip[0] + 0.3], [tip[1] - 0.3, tip[1] + 0.3]);
  assert.equal(Cut.preview([prev], body, reach).first, -1, "not met at the last active frame");
  const u = Cut.lastStretch(prev, 0.9, end, [body], reach);
  assert.ok(u > 0.9 && u <= 1, `met at u ${u}`);
  assert.equal(Cut.lastStretch(prev, 0.9, end, [slab(5)], reach), -1, "a body it does not reach");
  assert.equal(Cut.lastStretch(prev, 0.9, end, [body], Cut.reach(row(120, 900, 1, [zone(0, 900, "edged", 2)]), VOXEL_MM)), -1, "never for the sword");
  assert.equal(Cut.lastStretch(null, 0.9, end, [body], reach), -1);
  // its changes are revealed in step: the end blade on the trail reaches
  // a change at the touch
  const q = Cut.pending(), w = body.world, i = Cut.preview([end], body, reach).first;
  Cut.hold(q, [{ id: 1 }]);
  assert.equal(Cut.release(q, end, () => [w[3 * i], w[3 * i + 1], w[3 * i + 2]], reach).length, 1);
});
