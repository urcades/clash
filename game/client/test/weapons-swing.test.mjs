import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js", "hud.js"]);
const { Mat, Rig, Motion, Attack, Cut, Weapons, Hud } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const VOXEL = fixture.voxel_mm;
const HAND = rig.parts.findIndex((p) => p.id === "right-hand");

// The `arms` rows as the server seeds them (game/src/arms.rs). The new
// weapons' numbers are provisional: the tests read them from here and
// assert relations, never their values.
const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, ...flags,
});
const row = (grip_mm, length_mm, hands, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, zones,
});
const attack = (base_momentum, windup_ms, active_ms, recover_ms) => ({ base_momentum, windup_ms, active_ms, recover_ms });
const ARMS = {
  weapons: {
    broadsword: row(120, 900, 1, [zone(0, 900, "edged", 2, 45)]),
    dagger: row(100, 280, 1, [zone(0, 280, "edged", 2, 25, { pointed: true })]),
    mace: row(120, 700, 1, [zone(0, 520, "blunt", 12, 10), zone(520, 700, "blunt", 55, 60)]),
    "morning-star": row(120, 850, 1, [zone(0, 660, "blunt", 12, 10), zone(660, 850, "blunt", 60, 55, { spikes: 4 })]),
  },
  attacks: {
    "broadsword/light": attack(88, 180, 160, 260), "broadsword/heavy": attack(500, 420, 200, 480),
    "dagger/light": attack(50, 120, 110, 180), "dagger/heavy": attack(220, 280, 140, 320),
    "mace/light": attack(140, 260, 180, 340), "mace/heavy": attack(620, 520, 220, 600),
    "morning-star/light": attack(160, 300, 190, 380), "morning-star/heavy": attack(680, 580, 230, 660),
  },
};
const ONE_HANDED = ["mace", "morning-star", "dagger"];
const KINDS = ["light", "heavy"];
const VARIANTS = ["slash", "sweep", "backhand", "stab", "chop", "lunge"];

const root = { pos: [1.5, 0, -2], yaw: 0.7 };
const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
const base = Motion.angles(rig, standing);
const copy = (a) => {
  const out = {};
  for (const k in a) out[k] = a[k] instanceof Float64Array || Array.isArray(a[k]) ? Float64Array.from(a[k]) : a[k];
  return out;
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const holds = (id) => new Map([["1:1", { item: 9, weapon: id }]]);
// The swing the player would make with weapon `id` (as main.js makes it).
function swingOf(id, kind, variant, pitch = 0, t0 = 1000) {
  const s = Weapons.swingFor(ARMS, holds(id), 1, kind);
  return Attack.wield(Attack.start(s.def, kind, variant, t0, { pitch }), s.row);
}
const bladeAt = (weapon, swing, t) => Attack.blade(rig, Rig.matrices(rig, root, Rig.clamp(rig, Attack.apply(rig, copy(base), swing, t))), weapon);
const handAt = (swing, t) => {
  const m = Rig.matrices(rig, root, Rig.clamp(rig, Attack.apply(rig, copy(base), swing, t)));
  return [m[16 * HAND + 12], m[16 * HAND + 13], m[16 * HAND + 14]];
};

test("the_sword_is_unchanged", () => {
  // Recorded from the commit before this one (21f89f8) with the same
  // setup: each kind × variant × pitch, the blade at 8 points of the
  // active stage (Attack.path) and at 12 instants over the whole swing
  // (windup, active, recovery: the follow-through too).
  const recorded = JSON.parse(fs.readFileSync(new URL("./fixtures/sword-paths.json", import.meta.url), "utf8"));
  const sword = ARMS.weapons.broadsword;
  let worst = 0, count = 0;
  for (const kind of KINDS) for (const variant of VARIANTS) for (const pitch of [0, 0.4]) {
    const want = recorded[`${kind}|${variant}|${pitch}`];
    const swing = Attack.wield(Attack.start(ARMS.attacks[`broadsword/${kind}`], kind, variant, 1000, { pitch }), sword);
    assert.equal(swing.followScale, 1, "a sword's follow-through is its own");
    const path = Attack.path(rig, root, base, sword, swing, 0, 8).flatMap((b) => [...b.base, ...b.tip]);
    const total = swing.windup + swing.active + swing.recover, line = [];
    for (let i = 0; i < 12; i++) {
      const b = bladeAt(sword, swing, 1000 + (total * (i + 0.5)) / 12);
      line.push(...b.base, ...b.tip);
    }
    for (const [got, exp] of [[path, want.path], [line, want.timeline]]) {
      assert.equal(got.length, exp.length);
      for (let i = 0; i < got.length; i++) { worst = Math.max(worst, Math.abs(got[i] - exp[i])); count++; }
    }
  }
  assert.ok(worst < 1e-9, `the sword's blade moved by ${worst} m`);
  assert.equal(count, 2880);
});

test("each_one_handed_weapon_swings_every_variant_inside_joint_limits", () => {
  for (const id of ONE_HANDED) for (const kind of KINDS) for (const variant of VARIANTS) {
    const weapon = ARMS.weapons[id], swing = swingOf(id, kind, variant, 0.2);
    // the active stage: finite samples the weapon's length apart, moving
    const path = Attack.path(rig, root, base, weapon, swing, 0, 12);
    for (const b of path) {
      assert.ok([...b.base, ...b.tip].every(Number.isFinite), `${id} ${kind} ${variant}: finite`);
      assert.ok(Math.abs(dist(b.base, b.tip) - weapon.length_mm / 1000) < 1e-6, `${id}: its own length`);
    }
    let travel = 0;
    for (let i = 1; i < path.length; i++) travel += dist(path[i].tip, path[i - 1].tip);
    assert.ok(travel > 0.2, `${id} ${kind} ${variant}: the tip moves (${travel.toFixed(3)} m)`);
    // the whole swing: the arm's angles are the sword's, inside the joint
    // limits (clamping changes nothing)
    const total = swing.windup + swing.active + swing.recover;
    for (let i = 0; i <= 24; i++) {
      const a = Attack.apply(rig, copy(base), swing, swing.t0 + (total * i) / 24), b = Rig.clamp(rig, copy(a));
      for (const j of ["upper-right-arm", "lower-right-arm", "right-hand"]) {
        for (let d = 0; d < a[j].length; d++) assert.ok(Math.abs(a[j][d] - b[j][d]) < 1e-6, `${id} ${kind} ${variant} at ${i}/24: ${j}[${d}] ${a[j][d]} past its limit`);
      }
    }
  }
});

test("stage_times_come_from_the_weapon", () => {
  for (const id of [...ONE_HANDED, "broadsword"]) for (const kind of KINDS) {
    const def = ARMS.attacks[`${id}/${kind}`], swing = swingOf(id, kind, "slash");
    assert.deepEqual([swing.windup, swing.active, swing.recover], [def.windup_ms, def.active_ms, def.recover_ms], `${id} ${kind}`);
    assert.equal(Attack.activeEnd(swing), swing.t0 + def.windup_ms + def.active_ms);
  }
  // longer rows, a longer swing: the mace's heavy against the sword's
  const mace = ARMS.attacks["mace/heavy"], sword = ARMS.attacks["broadsword/heavy"];
  if (mace.active_ms > sword.active_ms) assert.ok(swingOf("mace", "heavy", "slash").active > swingOf("broadsword", "heavy", "slash").active);
  // the same keyed arm, its own timing: halfway through each one's active
  // stage the hand is in the same place
  for (const variant of VARIANTS) {
    const m = swingOf("mace", "light", variant), s = swingOf("broadsword", "light", variant);
    const hm = handAt(m, m.t0 + m.windup + m.active / 2), hs = handAt(s, s.t0 + s.windup + s.active / 2);
    assert.ok(dist(hm, hs) < 1e-9, `${variant}: the hand path is the sword's`);
  }
  // the carried pose is the same guard
  assert.deepEqual(Attack.apply(rig, copy(base), null, 0), Attack.apply(rig, copy(base), null, 0));
});

test("a_blunt_heavy_follows_through_further", () => {
  // the same rows for both, so only the follow-through differs: at the end
  // of the follow-through (the first FOLLOW_FOR of the recovery) the
  // mace's hand has gone further past where the active stage ended
  assert.equal(Attack.wield({}, ARMS.weapons.mace).followScale, Attack.BLUNT_FOLLOW);
  assert.equal(Attack.wield({}, ARMS.weapons["morning-star"]).followScale, Attack.BLUNT_FOLLOW);
  assert.equal(Attack.wield({}, ARMS.weapons.dagger).followScale, 1);
  const def = ARMS.attacks["broadsword/heavy"];
  for (const variant of ["slash", "sweep", "backhand", "chop"]) {
    const s = Attack.wield(Attack.start(def, "heavy", variant, 0, { pitch: 0 }), ARMS.weapons.broadsword);
    const m = Attack.wield(Attack.start(def, "heavy", variant, 0, { pitch: 0 }), ARMS.weapons.mace);
    const end = s.windup + s.active, peak = end + 0.35 * s.recover;
    const far = (w) => dist(handAt(w, end), handAt(w, peak));
    assert.ok(far(m) > far(s) * 1.1, `${variant}: ${far(m).toFixed(3)} vs ${far(s).toFixed(3)} m`);
    // and its active stage is the sword's
    assert.ok(dist(handAt(m, end - 1), handAt(s, end - 1)) < 1e-9);
  }
  // a light swing has no follow-through to scale; stabs hold extended
  for (const [kind, variant] of [["light", "slash"], ["heavy", "stab"], ["heavy", "lunge"]]) {
    const d = ARMS.attacks[`broadsword/${kind}`];
    const s = Attack.start(d, kind, variant, 0, { pitch: 0 }), m = Attack.wield(Attack.start(d, kind, variant, 0, { pitch: 0 }), ARMS.weapons.mace);
    const t = s.windup + s.active + 0.3 * s.recover;
    assert.ok(dist(handAt(m, t), handAt(s, t)) < 1e-9, `${kind} ${variant}`);
  }
});

test("a_dagger_swing_reaches_less_far_than_a_sword_swing", () => {
  const shoulder = (() => {
    const m = Rig.matrices(rig, root, Rig.zero(rig)), i = rig.parts.findIndex((p) => p.id === "upper-right-arm");
    return [m[16 * i + 12], m[16 * i + 13], m[16 * i + 14]];
  })();
  for (const kind of KINDS) for (const variant of VARIANTS) {
    const reach = (id) => Math.max(...Attack.path(rig, root, base, ARMS.weapons[id], swingOf(id, kind, variant), 0, 12).map((b) => dist(b.tip, shoulder)));
    const d = reach("dagger"), s = reach("broadsword");
    assert.ok(d < s - 0.3, `${kind} ${variant}: the dagger reaches ${d.toFixed(2)} m, the sword ${s.toFixed(2)} m`);
  }
  // the dagger's forward attack is the stab
  assert.equal(Attack.variant({ fwd: 1, side: 0, ground: true, boost: null }), "stab");
});

test("the_head_is_what_is_previewed_for_a_blunt_weapon", () => {
  const mace = ARMS.weapons.mace, h = Cut.head(mace, VOXEL), v = VOXEL / 1000;
  assert.equal(h.contact, "blunt");
  assert.ok(Math.abs(h.from - 520 / 700) < 1e-12 && h.to === 1);
  assert.ok(Math.abs(h.radius - (55 + VOXEL / 2) / 1000) < 1e-12);
  assert.equal(Cut.head(ARMS.weapons.broadsword, VOXEL).contact, "edged", "the sword's preview stays the edge's");
  // a block of voxels 30 cm deep from z = 0, x 0.2..0.8 m; the mace lies
  // along +x from the origin (its head over x 0.52..0.7) and sweeps in +z
  // into the block's face
  const pts = [];
  for (let x = 0.2; x <= 0.8 + 1e-9; x += v) for (let y = -0.1; y <= 0.1 + 1e-9; y += v) for (let z = 0; z <= 0.3 + 1e-9; z += v) pts.push(x, y, z);
  const body = { count: pts.length / 3, world: Float64Array.from(pts) };
  const samples = [];
  for (let i = 0; i <= 10; i++) { const z = -0.4 + (0.8 * i) / 10; samples.push({ base: [0, 0, z], tip: [0.7, 0, z] }); }
  const m = Cut.headPreview(samples, body, h);
  assert.ok(m.hits.length > 0 && m.first === m.hits[0]);
  // where it lands: the face it meets, within the head's radius of the
  // head as it is then; nothing by the haft, nothing deep in the block
  const head0 = 0.7 * h.from;
  for (const i of m.hits) {
    const [x, , z] = [pts[3 * i], pts[3 * i + 1], pts[3 * i + 2]];
    assert.ok(x > head0 - h.radius - 1e-9, `voxel at x ${x.toFixed(2)} is by the haft`);
    assert.ok(z < 2 * h.radius + v, `voxel at depth ${z.toFixed(2)} is past where the head lands`);
  }
  // the edge's preview of the same swing cuts all along the weapon, deep
  const edge = Cut.preview(samples, body, Cut.reach(mace, VOXEL));
  assert.ok(edge.hits.length > m.hits.length);
  assert.ok([...edge.hits].some((i) => pts[3 * i] < head0 - h.radius - 0.05));
  // the head lands where the haft has not yet met anything... and with the
  // block only under the haft, the head meets nothing
  const low = { count: 0, world: new Float64Array(0) };
  const under = [];
  for (let i = 0; i < pts.length; i += 3) if (pts[i] < 0.3) under.push(pts[i], pts[i + 1], pts[i + 2]);
  low.world = Float64Array.from(under); low.count = under.length / 3;
  const miss = Cut.headPreview(samples, low, h);
  assert.equal(miss.hits.length, 0);
  assert.equal(miss.first, -1);
  assert.equal(miss.firstAt, Infinity);
  // the cap holds
  assert.ok(Cut.headPreview(samples, body, h, 5).hits.length <= 5);
});

test("the_reticle_ends_in_the_head", () => {
  const W = 800, H = 500;
  const viewProj = Mat.multiply(Mat.perspective(Math.PI / 2, W / H, 0.05, 100), Mat.lookAt([0, 0, 0], [0, 0, -1], [0, 1, 0]));
  // a head 6 cm across at 2 m: the disc's radius in pixels shrinks with distance
  const near = Hud.discRadius([0, 0, -2], 0.06, viewProj, W, H), far = Hud.discRadius([0, 0, -4], 0.06, viewProj, W, H);
  assert.ok(near > 0 && Math.abs(near / far - 2) < 0.01, `${near} at 2 m, ${far} at 4 m`);
  assert.equal(Hud.discRadius([0, 0, 2], 0.06, viewProj, W, H), 0, "behind the camera");
  const recorder = () => {
    const calls = [];
    return new Proxy({ calls }, {
      get(target, key) {
        if (key in target) return target[key];
        if (key === "measureText") return (t) => ({ width: t.length * 7 });
        return (...args) => calls.push([key, ...args]);
      },
      set(target, key, value) { calls.push([`=${String(key)}`, value]); return true; },
    });
  };
  const path = [{ x: 100, y: 200 }, { x: 200, y: 210 }, { x: 300, y: 200 }];
  const arcsAt = (calls, x, y) => calls.filter((c) => c[0] === "arc" && c[1] === x && c[2] === y);
  const filledAfter = (calls, arc) => calls.slice(calls.indexOf(arc)).findIndex((c) => c[0] === "fill") >= 0;
  // a line path ends in a filled disc of the head's radius
  const ctx = recorder();
  Hud.draw(ctx, { width: W, height: H, points: path, lines: [], reach: true, contact: null, head: 12 });
  const disc = arcsAt(ctx.calls, 300, 200);
  assert.equal(disc.length, 1);
  assert.equal(disc[0][3], 12);
  assert.ok(filledAfter(ctx.calls, disc[0]));
  // no head (the sword): no disc
  const plain = recorder();
  Hud.draw(plain, { width: W, height: H, points: path, lines: [], reach: true, contact: null });
  assert.equal(arcsAt(plain.calls, 300, 200).length, 0);
  // a thrust's short path stays the ring
  const ring = recorder();
  Hud.draw(ring, { width: W, height: H, points: [{ x: 300, y: 200 }, { x: 305, y: 202 }], lines: [], reach: true, contact: null, head: 12 });
  const r = arcsAt(ring.calls, 305, 202);
  assert.equal(r.length, 1);
  assert.notEqual(r[0][3], 12);
});
