// The spear in one hand (style "spear1": the `spear-1h` shape row, or the
// spear's own row asked with grip 1): the six thrusts as one-arm strokes of
// the palm at the shaft's middle, shorter than the two-handed ones and
// straighter; a couched carried pose; the left hand free; in the left hand
// the right-handed stroke mirrored (3A-2's mirror). The two-handed spear is
// as it was.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";
import { serverCos } from "../tools/swing-metrics.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js"]);
const { Rig, Motion, Attack, Weapons } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const VOXEL = fixture.voxel_mm;

// the rows as game/src/arms.rs seeds them
const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, ...flags,
});
const row = (grip_mm, length_mm, hands, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, speed_pm: 250, zones,
});
const SPEAR = row(800, 1600, 2, [zone(0, 1300, "blunt", 15, 2000), zone(1300, 1600, "piercing", 6, 1900, { pointed: true })]);
const SPEAR_1H = row(1200, 1200, 1, [zone(0, 900, "blunt", 15, 2000), zone(900, 1200, "piercing", 6, 1900, { pointed: true })]);
const attack = (base_momentum, windup_ms, active_ms, recover_ms) => ({ base_momentum, windup_ms, active_ms, recover_ms });
const DEFS_2H = { light: attack(80, 220, 180, 300), heavy: attack(90, 460, 220, 520) };
const DEFS_1H = { light: attack(60, 183, 150, 240), heavy: attack(68, 383, 183, 416) };
const VARIANTS = ["thrust", "lunge", "jab-left", "jab-right", "draw-thrust", "plunge"];
const KINDS = ["light", "heavy"];
const PITCHES = [-0.4, 0, 0.4];
const LEFT_ARM = ["upper-left-arm", "lower-left-arm", "left-hand", "left-fingers"];
const RIGHT_ARM = ["upper-right-arm", "lower-right-arm", "right-hand"];

const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
const walking = { speed: 5, stride: 2.3, air: 0, boost: 0, t: 3 };
const base = Motion.angles(rig, standing);
const copy = (a) => {
  const out = {};
  for (const k in a) out[k] = a[k] instanceof Float64Array || Array.isArray(a[k]) ? Float64Array.from(a[k]) : a[k];
  return out;
};
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const angle = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * 180) / Math.PI;
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mirror = (p) => [-p[0], p[1], p[2]];

// body frame = world: at the origin facing +z (Rig turns the root by yaw + π)
const ROOT = { pos: [0, 0, 0], yaw: Math.PI };
// a held swing let go after `charge` of its full charge (as the swing tool's strokeRun)
function swingOf(rowOf, kind, variant, pitch = 0, charge = 0, hand) {
  const defs = rowOf === SPEAR ? DEFS_2H : DEFS_1H;
  const s = Attack.wield(Attack.start(defs[kind], kind, variant, 1000, { pitch }, { chargeMs: 1000, quicken: 0.25 }), rowOf, hand ? { hand } : undefined);
  Attack.release(s, 1000 + s.windup + charge * 1000);
  return s;
}
const total = (s) => s.windup + s.holdMs + s.active + s.recover;
// the weapon over the active stage: { base (the palm), tip, y }
const active = (rowOf, s, n = 25) => Attack.path(rig, ROOT, base, rowOf, s, 0, n).map((o) => ({ base: o.base, tip: o.tip, y: unit(sub(o.tip, o.base)) }));
const bladeAt = (rowOf, angles, hand) => Attack.blade(rig, Rig.matrices(rig, ROOT, Rig.clamp(rig, angles)), rowOf, hand);

// Every case: kind × variant × pitch × charge (uncharged and fully charged).
function* cases() {
  for (const kind of KINDS) for (const variant of VARIANTS) for (const pitch of PITCHES) for (const charge of [0, 1]) yield { kind, variant, pitch, charge };
}

test("the_one_handed_spear_is_its_own_style", () => {
  assert.equal(Attack.style(SPEAR_1H), "spear1");
  assert.equal(Attack.style(SPEAR, 1), "spear1");
  assert.equal(Attack.carryOf(SPEAR_1H), "spear1");
  assert.equal(Attack.carryOf(SPEAR, 1), "spear1");
  assert.equal(Attack.carryOf(SPEAR), "spear");
  for (const hand of ["left", "right"]) {
    const s = swingOf(SPEAR_1H, "light", "thrust", 0, 0, hand);
    assert.equal(s.style, "spear1");
    assert.equal(s.hand, hand, "a one-handed spear is held in either hand");
    assert.equal(s.strokeLever, 1.2, "the point 1200 mm ahead of the palm");
  }
  // the thrust variants, as the two-handed spear's
  for (const ground of [true, false]) for (const boost of [true, null]) for (const fwd of [-1, 0, 1]) for (const side of [-1, 0, 1]) {
    const m = { fwd, side, ground, boost };
    assert.equal(Attack.variant(m, "spear1"), Attack.variant(m, "spear"), JSON.stringify(m));
  }
  // the weapon: base at the palm, the point 1.2 m ahead of it
  const b = bladeAt(SPEAR_1H, Attack.apply(rig, copy(base), null, 0, SPEAR_1H));
  assert.ok(Math.abs(gap(b.base, b.tip) - 1.2) < 1e-6);
});

test("the_drawn_spear_matches_its_blade", () => {
  // the model (Weapons.model) from its row: the shaft g = 1200 mm behind
  // the base (the hand), the head's point n = 1200 mm ahead; the matrix
  // puts the model's base at Attack.blade's base, its rows along the blade
  const v = VOXEL / 1000, cells = Weapons.model(SPEAR_1H, VOXEL), ys = cells.map((c) => c.y);
  assert.equal(Math.min(...ys), -Math.round(1200 / VOXEL), "the butt 1200 mm behind the hand");
  assert.equal(Math.max(...ys) + 1, Math.round(1200 / VOXEL), "the point 1200 mm ahead of it");
  for (const hand of ["right", "left"]) {
    const bones = Rig.matrices(rig, ROOT, Rig.clamp(rig, Attack.apply(rig, copy(base), null, 0, SPEAR_1H, hand)));
    const m = Attack.swordMatrix(rig, bones, SPEAR_1H, v, undefined, hand), b = Attack.blade(rig, bones, SPEAR_1H, hand);
    // (the model's cells, `v` m each, are centred on their coordinates: the
    // row y spans y ± ½; the matrix's axes are unit, the cell size scales)
    const at = (x, y, z) => [0, 1, 2].map((r) => (m[r] * x + m[4 + r] * y + m[8 + r] * z) * v + m[12 + r]);
    // the base is the palm (the hand at the shaft's middle), not 1.2 m ahead of it
    const h = 16 * rig.parts.findIndex((p) => p.id === `${hand}-hand`), wrist = [bones[h + 12], bones[h + 13], bones[h + 14]];
    assert.ok(gap(b.base, wrist) < 0.12, `${hand}: the base is ${gap(b.base, wrist).toFixed(3)} m from the wrist`);
    assert.ok(gap(at(-0.5, -0.5, 0), b.base) < 1e-5, `${hand}: the model's base is ${gap(at(-0.5, -0.5, 0), b.base)} m off the blade's`);
    assert.ok(gap(at(-0.5, Math.max(...ys) + 0.5, 0), b.tip) < 1e-5, `${hand}: the model's point is the blade's tip`);
  }
});

test("one_handed_strokes_are_straight", () => {
  // the shaft within 5° of the stroke line (the point's, from its first
  // place to its last) through the active stage
  let worst = 0, at = "";
  for (const c of cases()) {
    const st = active(SPEAR_1H, swingOf(SPEAR_1H, c.kind, c.variant, c.pitch, c.charge)), line = sub(st[st.length - 1].tip, st[0].tip);
    for (const o of st) { const a = angle(o.y, line); if (a > worst) { worst = a; at = JSON.stringify(c); } }
  }
  if (process.env.SHOW_WORST) console.log(`straight: worst ${worst.toFixed(2)}° at ${at}`);
  assert.ok(worst <= 5, `the shaft is ${worst.toFixed(2)}° off the stroke line at ${at}`);
});

test("one_handed_strokes_are_shorter", () => {
  // the palm's travel through the active stage: 0.75 ± 0.05 of the
  // two-handed stroke's (the rear palm's), case by case
  const rows = [];
  for (const c of cases()) {
    const one = active(SPEAR_1H, swingOf(SPEAR_1H, c.kind, c.variant, c.pitch, c.charge)), two = active(SPEAR, swingOf(SPEAR, c.kind, c.variant, c.pitch, c.charge));
    const r = gap(one[one.length - 1].base, one[0].base) / gap(two[two.length - 1].base, two[0].base);
    rows.push([r, JSON.stringify(c)]);
    assert.ok(Math.abs(r - 0.75) <= 0.05, `${JSON.stringify(c)}: the palm travels ${r.toFixed(3)} of the two-handed stroke's`);
  }
  if (process.env.SHOW_WORST) console.log(`reach: ${Math.min(...rows.map((x) => x[0])).toFixed(3)} .. ${Math.max(...rows.map((x) => x[0])).toFixed(3)}`);
});

test("one_handed_strokes_stay_inside_joint_limits", () => {
  for (const hand of ["right", "left"]) for (const c of cases()) {
    const s = swingOf(SPEAR_1H, c.kind, c.variant, c.pitch, c.charge, hand), T = total(s);
    for (let i = 0; i <= 24; i++) {
      const a = Attack.apply(rig, copy(base), s, s.t0 + (T * i) / 24, SPEAR_1H), b = Rig.clamp(rig, copy(a));
      for (const j of ["torso", ...(hand === "left" ? LEFT_ARM : RIGHT_ARM)]) for (let d = 0; d < a[j].length; d++) {
        assert.ok(Math.abs(a[j][d] - b[j][d]) < 1e-6, `${hand} ${JSON.stringify(c)} at ${i}/24: ${j}[${d}] ${a[j][d]} past its limit`);
      }
    }
  }
});

test("the_left_arm_is_free", () => {
  // a right-handed one-handed spear: `apply` leaves the left arm and
  // fingers as they came (no lead hand: neither twoHands nor offHand is
  // part of the pose), walking or standing, through every stroke and the
  // carried pose
  for (const from of [Motion.angles(rig, standing), Motion.angles(rig, walking)]) {
    const check = (a, what) => { for (const j of LEFT_ARM) assert.deepEqual(Array.from(a[j]), Array.from(from[j]), `${what}: ${j}`); };
    check(Attack.apply(rig, copy(from), null, 0, SPEAR_1H), "carried");
    check(Attack.apply(rig, copy(from), null, 0, SPEAR, "right", 1), "carried (the spear's row, grip 1)");
    for (const kind of KINDS) for (const variant of VARIANTS) {
      const s = swingOf(SPEAR_1H, kind, variant, 0.2, 0.5), T = total(s);
      for (let i = 0; i <= 12; i++) check(Attack.apply(rig, copy(from), s, s.t0 + (T * i) / 12, SPEAR_1H), `${kind} ${variant} ${i}/12`);
    }
    // the lead hand's and the two-handed blade's left arm leave it alone
    for (const row of [SPEAR_1H]) {
      const a = Attack.apply(rig, copy(from), null, 0, row);
      assert.equal(Attack.twoHands(rig, a, row, {}, 0), null, "twoHands: no lead hand");
      assert.equal(Attack.offHand(rig, a, row, {}, 0), null, "offHand: no blade");
      check(a, "after twoHands and offHand");
    }
  }
});

test("the_one_handed_spear_wants_its_shape_row", () => {
  const W = { spear: SPEAR, "spear-1h": SPEAR_1H, broadsword: row(120, 900, 1, [zone(0, 900, "edged", 2, 45)]) };
  assert.equal(Attack.rowFor(W, "spear", 1), SPEAR_1H);
  assert.equal(Attack.rowFor(W, "spear", 2), SPEAR);
  assert.equal(Attack.rowFor(W, "spear"), SPEAR);
  assert.equal(Attack.rowFor(W, "broadsword", 2), W.broadsword);
  assert.equal(Attack.rowFor(W, "nothing", 1), null);
  // the two-handed row given with grip 1: warned (once), and thrust with the
  // one-handed lever all the same
  const warn = console.warn, said = [];
  console.warn = (...m) => said.push(m.join(" "));
  try {
    const def = { windup_ms: 200, active_ms: 150, recover_ms: 300 };
    const wrong = Attack.wield(Attack.start(def, "light", "thrust", 0), SPEAR, { grip: 1 });
    Attack.wield(Attack.start(def, "light", "thrust", 0), SPEAR, { grip: 1 });
    const right = Attack.wield(Attack.start(def, "light", "thrust", 0), SPEAR_1H);
    assert.equal(wrong.style, "spear1");
    assert.equal(wrong.strokeLever, right.strokeLever);
    assert.equal(said.length, 1, "warned once");
  } finally { console.warn = warn; }
});

test("a_left_handed_spear_is_the_mirror", () => {
  // as either-hand.test.mjs's: the left stroke is its right-handed twin
  // (variant side swapped) mirrored about the centre plane, within 1e-6 m
  let worst = 0, count = 0;
  for (const c of cases()) {
    const left = swingOf(SPEAR_1H, c.kind, c.variant, c.pitch, c.charge, "left"), twin = swingOf(SPEAR_1H, c.kind, Attack.mirrorVariant(c.variant), c.pitch, c.charge);
    assert.equal(left.hand, "left");
    const T = total(left);
    for (let i = 0; i < 12; i++) {
      const t = left.t0 + (T * (i + 0.5)) / 12;
      const l = bladeAt(SPEAR_1H, Attack.apply(rig, copy(base), left, t, SPEAR_1H), "left"), r = bladeAt(SPEAR_1H, Attack.apply(rig, copy(base), twin, t, SPEAR_1H));
      worst = Math.max(worst, gap(l.base, mirror(r.base)), gap(l.tip, mirror(r.tip)));
      count++;
    }
  }
  // the carried pose
  const l = bladeAt(SPEAR_1H, Attack.apply(rig, copy(base), null, 0, SPEAR_1H, "left"), "left"), r = bladeAt(SPEAR_1H, Attack.apply(rig, copy(base), null, 0, SPEAR_1H));
  worst = Math.max(worst, gap(l.base, mirror(r.base)), gap(l.tip, mirror(r.tip)));
  assert.ok(l.base[0] > 0 && r.base[0] < 0, "each on its own side");
  assert.ok(count > 800);
  assert.ok(worst < 1e-6, `the left stroke is ${worst} m off the mirror`);
  // and it aims as its twin
  for (const v of VARIANTS) for (const h of [0.9, 1.3, 1.6]) {
    const left = swingOf(SPEAR_1H, "light", v, 0, 0, "left"), twin = swingOf(SPEAR_1H, "light", Attack.mirrorVariant(v), 0, 0);
    assert.equal(Attack.aimPitch(left, SPEAR_1H, h, rig), Attack.aimPitch(twin, SPEAR_1H, h, rig), `${v} at ${h} m`);
  }
});

test("the_point_drives_in", () => {
  // every one-handed thrust drives its point in along the shaft: drivesIn,
  // and the server's own judgement of the head's travel against the shaft
  // (the piercing zone 900..1200 mm of the 1200) at least 0.98
  let least = 1, at = "";
  for (const c of cases()) {
    const s = swingOf(SPEAR_1H, c.kind, c.variant, c.pitch, c.charge);
    assert.equal(Attack.drivesIn(s, SPEAR_1H), true, JSON.stringify(c));
    for (const u of [0, 0.5]) {
      const k = serverCos(Attack.path(rig, ROOT, base, SPEAR_1H, s, u, 12), [0.75, 0.9, 0.95, 1]);
      if (k < least) { least = k; at = `${JSON.stringify(c)} from ${u}`; }
    }
  }
  assert.equal(Attack.drivesIn(swingOf(SPEAR, "light", "thrust"), SPEAR), true);
  if (process.env.SHOW_WORST) console.log(`drives in: least ${least.toFixed(4)} at ${at}`);
  assert.ok(least >= 0.98, `the server finds the point only ${least.toFixed(4)} along the shaft at ${at}`);
});

test("one_handed_aim_covers_the_spear", () => {
  // aimPitch inverts the one-handed stroke's own spot (strokeSpot "spear1")
  for (const v of VARIANTS) {
    const s = swingOf(SPEAR_1H, "light", v), spot = (p) => Attack._internals.strokeSpot("spear1", SPEAR_1H, "light", 0, v, p)[1];
    const lo = spot(-1.2), hi = spot(1.2);
    assert.ok(hi > lo + 0.3, `${v}: the aim raises the point (${lo.toFixed(2)} .. ${hi.toFixed(2)})`);
    for (const h of [lo + 0.1, (lo + hi) / 2, hi - 0.1]) {
      const p = Attack.aimPitch(s, SPEAR_1H, h, rig);
      assert.ok(Math.abs(spot(p) - h) < 0.005, `${v}: aimed at ${h.toFixed(2)} m the point is at ${spot(p).toFixed(3)}`);
    }
  }
});

// The rest-pose body's skin (game/src/sculpt.rs `trunk` and `leg`, in
// metres, body frame; the parts' plain union, which is at most a blend
// radius / 4 = 12.5 mm inside the sculpt's smooth union): negative inside.
function skin(p) {
  const q = [Math.abs(p[0]) * 1000, p[1] * 1000, p[2] * 1000];
  const ell = (c, r) => {
    const d = sub(q, c), k0 = Math.hypot(d[0] / r[0], d[1] / r[1], d[2] / r[2]), k1 = Math.hypot(d[0] / (r[0] * r[0]), d[1] / (r[1] * r[1]), d[2] / (r[2] * r[2]));
    return k1 === 0 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
  };
  const cap = (a, b, ra, rb) => {
    const ba = sub(b, a), pa = sub(q, a), t = Math.max(0, Math.min(1, dot(pa, ba) / dot(ba, ba)));
    return Math.hypot(...pa.map((v, i) => v - ba[i] * t)) - (ra + (rb - ra) * t);
  };
  const d = Math.min(
    ell([0, 1292, 6], [150, 180, 124]), ell([64, 1320, 70], [70, 56, 46]), ell([112, 1236, -34], [52, 110, 74]), ell([212, 1356, 0], [64, 64, 62]),
    ell([0, 1090, 8], [128, 160, 98]), ell([0, 942, -4], [156, 118, 104]), ell([64, 892, -66], [84, 100, 76]),
    cap([90, 908, 0], [98, 502, 8], 86, 46), ell([98, 720, 40], [52, 210, 60]), cap([98, 502, 8], [106, 92, -10], 40, 40),
  );
  return d / 1000;
}

test("the_carried_spear_points_forward", () => {
  // couched under the forearm: the point forward and a little up, ahead of
  // the body; the 1.2 m of shaft behind the hand clear of the trunk and
  // legs and above the ground, standing
  const a = Attack.apply(rig, copy(base), null, 0, SPEAR_1H), b = bladeAt(SPEAR_1H, a), y = unit(sub(b.tip, b.base));
  const pitch = (Math.asin(y[1]) * 180) / Math.PI, yaw = (Math.atan2(y[0], y[2]) * 180) / Math.PI;
  assert.ok(pitch >= 3 && pitch <= 20, `the point ${pitch.toFixed(1)}° up`);
  assert.ok(Math.abs(yaw) <= 15, `the point ${yaw.toFixed(1)}° aside`);
  assert.ok(b.tip[2] > 1.0, `the point ${b.tip[2].toFixed(2)} m ahead`);
  const butt = b.base.map((v, i) => v - 1.2 * y[i]);
  let clear = Infinity;
  for (let i = 0; i <= 60; i++) clear = Math.min(clear, skin(butt.map((v, k) => v + (b.base[k] - v) * (i / 60))));
  if (process.env.SHOW_WORST) console.log(`carried: pitch ${pitch.toFixed(1)}°, yaw ${yaw.toFixed(1)}°, palm ${b.base.map((v) => v.toFixed(3))}, butt ${butt.map((v) => v.toFixed(3))}, clear of the body by ${(1000 * clear).toFixed(0)} mm`);
  assert.ok(clear >= 0.03, `the shaft behind the hand passes ${(1000 * clear).toFixed(0)} mm from the skin`);
  assert.ok(butt[1] >= 0.3, `the butt ${butt[1].toFixed(2)} m above the ground`);
  // the spear's own row asked with grip 1 is carried the same
  assert.deepEqual(Attack.apply(rig, copy(base), null, 0, SPEAR, "right", 1), a);
  // the two-handed guard is not this one
  assert.notDeepEqual(Attack.apply(rig, copy(base), null, 0, SPEAR), a);
});

test("two_handed_spear_strokes_are_untouched", () => {
  // recorded before the one-handed spear by tools/record-spear.mjs
  const recorded = JSON.parse(fs.readFileSync(new URL("./fixtures/two-handed-spear-poses.json", import.meta.url), "utf8"));
  let worst = 0, count = 0;
  const compare = (a, want) => {
    for (const j in rig.joints) for (let d = 0; d < a[j].length; d++) { worst = Math.max(worst, Math.abs(a[j][d] - want[j][d])); count++; }
    assert.equal(Number.isFinite(a.lift), want.lift !== null);
    if (want.lift !== null) worst = Math.max(worst, Math.abs(a.lift - want.lift));
  };
  // (the joints of the standing pose alone, as recorded)
  const fresh = () => { const a = {}; for (const j in rig.joints) a[j] = Float64Array.from(base[j]); return a; };
  for (const opts of [undefined, { grip: 2 }]) {
    compare(Attack.apply(rig, fresh(), null, 0, SPEAR, "right", opts && opts.grip), recorded.guard[0]);
    for (const key of Object.keys(recorded)) {
      if (key === "guard") continue;
      const [kind, variant, pitch, charge] = key.split("|");
      const s = Attack.wield(Attack.start(DEFS_2H[kind], kind, variant, 1000, { pitch: Number(pitch) }, { chargeMs: 1000, quicken: 0.25 }), SPEAR, opts);
      assert.equal(s.style, "spear");
      Attack.release(s, 1000 + s.windup + Number(charge) * 1000);
      const end = 1000 + s.windup + Number(charge) * 1000 + s.active + s.recover;
      recorded[key].forEach((want, i) => compare(Attack.apply(rig, fresh(), s, 1000 + ((end - 1000) * (i + 0.5)) / 12, SPEAR), want));
    }
  }
  assert.ok(count > 0);
  assert.ok(worst < 1e-9, `a two-handed spear pose moved by ${worst}°`);
});

test("the_spear_fixture_has_no_dip", () => {
  // a low aim no longer dips the body (re-recorded at its 20 low-aim
  // entries, owner-approved): every pose's root lift, in every entry, is
  // the carried pose's
  const recorded = JSON.parse(fs.readFileSync(new URL("./fixtures/two-handed-spear-poses.json", import.meta.url), "utf8"));
  const lift = recorded.guard[0].lift;
  let count = 0;
  for (const [key, poses] of Object.entries(recorded)) poses.forEach((p, i) => { assert.equal(p.lift, lift, `${key} pose ${i}`); count++; });
  assert.equal(count, 1 + 72 * 12);
});
