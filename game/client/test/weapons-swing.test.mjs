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
  // Recorded with the same setup (again when the swings were reworked, PR
  // 262): each kind × variant × pitch, the blade at 8 points of the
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
  // (the dagger stabs: its own variants, dagger.test.mjs)
  for (const id of ONE_HANDED.filter((w) => w !== "dagger")) for (const kind of KINDS) for (const variant of VARIANTS) {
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
  // longer rows, a longer swing: rows made here, the mace's active stage
  // 60 ms longer than the sword's
  const rows = (id, active) => ({ ...ARMS, attacks: { ...ARMS.attacks, [`${id}/heavy`]: { ...ARMS.attacks["broadsword/heavy"], active_ms: active } } });
  const long = Weapons.swingFor(rows("mace", 260), holds("mace"), 1, "heavy"), short = Weapons.swingFor(rows("broadsword", 200), holds("broadsword"), 1, "heavy");
  assert.ok(Attack.start(long.def, "heavy", "slash", 0).active > Attack.start(short.def, "heavy", "slash", 0).active);
  // the same keyed arm, its own timing: halfway through each one's active
  // stage the hand is in the same place
  for (const variant of VARIANTS) {
    const m = swingOf("mace", "light", variant), s = swingOf("broadsword", "light", variant);
    const hm = handAt(m, m.t0 + m.windup + m.active / 2), hs = handAt(s, s.t0 + s.windup + s.active / 2);
    assert.ok(dist(hm, hs) < 1e-9, `${variant}: the hand path is the sword's`);
  }
  // the carried pose is the same guard: a mace's and a morning star's (no
  // swing, the weapon held) are the sword's
  const guard = (id) => Attack.apply(rig, copy(base), null, 0, ARMS.weapons[id]);
  for (const id of ["mace", "morning-star"]) assert.deepEqual(guard(id), guard("broadsword"), id);
  assert.deepEqual(guard("broadsword"), Attack.apply(rig, copy(base), null, 0), "and the one with no weapon given");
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

test("a_dagger_stab_reaches_less_far_than_a_sword_swing", () => {
  const shoulder = (() => {
    const m = Rig.matrices(rig, root, Rig.zero(rig)), i = rig.parts.findIndex((p) => p.id === "upper-right-arm");
    return [m[16 * i + 12], m[16 * i + 13], m[16 * i + 14]];
  })();
  const reach = (id, kind, variant) => Math.max(...Attack.path(rig, root, base, ARMS.weapons[id], swingOf(id, kind, variant), 0, 12).map((b) => dist(b.tip, shoulder)));
  // every dagger stab (its own variants) falls at least 0.3 m short of the
  // sword's own stab, the sword's longest reach ahead (measured: 0.34 m
  // short at the least, the plunge; the stabs 0.50 m)
  for (const kind of KINDS) for (const variant of ["stab", "lunge", "draw-stab", "hook-stab-left", "hook-stab-right", "plunge"]) {
    const d = reach("dagger", kind, variant), s = reach("broadsword", kind, "stab");
    assert.ok(d < s - 0.3, `${kind} ${variant}: the dagger reaches ${d.toFixed(2)} m, the sword's stab ${s.toFixed(2)} m`);
  }
  // the dagger's forward attack is the stab
  assert.equal(Attack.variant({ fwd: 1, side: 0, ground: true, boost: null }, "dagger"), "stab");
});

test("the_head_is_what_is_previewed_for_a_blunt_weapon", () => {
  const mace = ARMS.weapons.mace, h = Cut.head(mace, VOXEL), v = VOXEL / 1000, reach = Cut.reach(mace, VOXEL);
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
  const m = Cut.landing(samples, body, reach);
  assert.ok(m.hits.length > 0 && m.first === m.hits[0]);
  // where it lands: the face it meets, each voxel within its zone's reach
  // of the weapon as it is then, nothing deep in the block; the head's
  // reach is the thicker, so its voxels lead
  const zoneR = (x) => (x / 0.7 >= 520 / 700 ? reach.zones[1].r : reach.zones[0].r);
  for (const i of m.hits) {
    const [x, , z] = [pts[3 * i], pts[3 * i + 1], pts[3 * i + 2]];
    assert.ok(z < 2 * reach.max + v, `voxel at depth ${z.toFixed(2)} is past where the mace lands`);
    assert.ok(x <= 0.7 + zoneR(0.7), `voxel at x ${x.toFixed(2)} is past the tip`);
  }
  assert.ok(pts[3 * m.first] >= 0.7 * h.from - h.radius, "the head meets first");
  // the contact test fires at the same instant the preview lands
  let fired = -1;
  for (let k = 1; k < samples.length && fired < 0; k++) {
    const f = Cut.firstTouch(samples[k - 1], samples[k], body.world, reach);
    if (f >= 0) fired = k - 1 + f;
  }
  assert.ok(Math.abs(fired - m.firstAt) < 1e-9, `the trigger at ${fired}, the preview at ${m.firstAt}`);
  // the edge's preview of the same swing cuts all along the weapon, deep
  const edge = Cut.preview(samples, body, reach);
  assert.ok(edge.hits.length > m.hits.length);
  // a block only under the haft: the haft lands, it is previewed AND the
  // contact test fires (the reticle and the trigger agree)
  const under = [];
  for (let i = 0; i < pts.length; i += 3) if (pts[i] < 0.3) under.push(pts[i], pts[i + 1], pts[i + 2]);
  const low = { count: under.length / 3, world: Float64Array.from(under) };
  const haft = Cut.landing(samples, low, reach);
  assert.ok(haft.hits.length > 0 && Number.isFinite(haft.firstAt), "the haft's blow is previewed");
  let haftFired = -1;
  for (let k = 1; k < samples.length && haftFired < 0; k++) {
    const f = Cut.firstTouch(samples[k - 1], samples[k], low.world, reach);
    if (f >= 0) haftFired = k - 1 + f;
  }
  assert.ok(Math.abs(haftFired - haft.firstAt) < 1e-9, "and it triggers there");
  // the haft's reach is its own: a voxel just inside the head's grown cube
  // from the haft, but outside the haft's, is not met
  const g0 = reach.zones[0].g, g1 = reach.zones[1].g, gap = (g0 + g1) / 2;
  const lone = { count: 1, world: Float64Array.from([0.2, 0, gap]) };
  assert.equal(Cut.landing([{ base: [0, 0, 0], tip: [0.7, 0, 0] }], lone, reach).hits.length, 0);
  assert.equal(Cut.firstTouch(null, { base: [0, 0, 0], tip: [0.7, 0, 0] }, lone.world, reach), -1);
  const atHead = { count: 1, world: Float64Array.from([0.65, 0, gap]) };
  assert.equal(Cut.landing([{ base: [0, 0, 0], tip: [0.7, 0, 0] }], atHead, reach).hits.length, 1);
  assert.equal(Cut.firstTouch(null, { base: [0, 0, 0], tip: [0.7, 0, 0] }, atHead.world, reach), 1);
  // the cap holds
  assert.ok(Cut.landing(samples, body, reach, 5).hits.length <= 5);
});

test("the_swords_contact_is_unchanged", () => {
  // recorded with the commit before zone-aware reach (scratch contact.mjs
  // on HEAD 6cf7a34): the sword's reach, preview, triggers, contact span
  // and nearby bodies for a fixed scene
  const want = JSON.parse(fs.readFileSync(new URL("./fixtures/sword-contact.json", import.meta.url), "utf8"));
  const SWORD = ARMS.weapons.broadsword, PLAIN = { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 2, contact_area: 45 };
  const v = 0.02, pts = [];
  for (let x = 0.3; x <= 0.7 + 1e-9; x += v) for (let y = 0.9; y <= 1.3 + 1e-9; y += v) for (let z = 0.1; z <= 0.3 + 1e-9; z += v) pts.push(x, y, z);
  const body = { count: pts.length / 3, world: Float64Array.from(pts) };
  const samples = [];
  for (let i = 0; i <= 12; i++) { const a = -0.6 + (1.4 * i) / 12; samples.push({ base: [0.1, 1.1, 0.2 + 0 * a], tip: [0.1 + 0.9 * Math.cos(a), 1.1 + 0.9 * Math.sin(a), 0.2] }); }
  const reach = Cut.reach(SWORD, 20);
  assert.equal(reach, want.reach);
  assert.equal(Cut.reach(PLAIN, 20), want.plain);
  const p = Cut.preview(samples, body, reach);
  assert.deepEqual(Array.from(p.hits), want.hits);
  assert.equal(p.firstAt, want.firstAt);
  const touch = [];
  for (let i = 1; i < samples.length; i++) touch.push(Cut.firstTouch(samples[i - 1], samples[i], body.world, reach));
  assert.deepEqual(touch, want.touch);
  assert.deepEqual(Cut.contactSpan(samples[6], body.world, body.count, reach), want.span);
  assert.deepEqual(Cut.nearby(samples, [{ id: 1, centre: [0.5, 1.1, 0.2], radius: 0.3 }, { id: 2, centre: [3, 1, 3], radius: 0.3 }], reach).map((b) => b.id), want.near);
});

test("the_reticle_ends_in_the_head", () => {
  const W = 800, H = 500;
  const viewProj = Mat.multiply(Mat.perspective(Math.PI / 2, W / H, 0.05, 100), Mat.lookAt([0, 0, 0], [0, 0, -1], [0, 1, 0]));
  // a head 6 cm across at 2 m: the disc's radius in pixels shrinks with distance
  const near = Hud.discRadius([0, 0, -2], 0.06, viewProj, W, H), far = Hud.discRadius([0, 0, -4], 0.06, viewProj, W, H);
  assert.ok(near > 0 && Math.abs(near / far - 2) < 0.01, `${near} at 2 m, ${far} at 4 m`);
  const a = Hud.project([0, 0, -2], viewProj, W, H), b = Hud.project([0, 0.06, -2], viewProj, W, H);
  assert.ok(Math.abs(near - Math.hypot(b.x - a.x, b.y - a.y)) < 1e-9, "as the two projections have it");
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
  // a line path's disc is filled, on the head's middle, at the head's radius
  const ctx = recorder();
  Hud.draw(ctx, { width: W, height: H, points: path, lines: [], reach: true, contact: null, head: { x: 290, y: 204, r: 12 } });
  const disc = arcsAt(ctx.calls, 290, 204);
  assert.equal(disc.length, 1);
  assert.equal(disc[0][3], 12);
  assert.ok(filledAfter(ctx.calls, disc[0]));
  // capped at 28 px, at least 3
  const big = recorder();
  Hud.draw(big, { width: W, height: H, points: path, lines: [], reach: true, contact: null, head: { x: 290, y: 204, r: 90 } });
  assert.equal(arcsAt(big.calls, 290, 204)[0][3], 28);
  const small = recorder();
  Hud.draw(small, { width: W, height: H, points: path, lines: [], reach: true, contact: null, head: { x: 290, y: 204, r: 1 } });
  assert.equal(arcsAt(small.calls, 290, 204)[0][3], 3);
  // no head (the sword): no disc
  const plain = recorder();
  Hud.draw(plain, { width: W, height: H, points: path, lines: [], reach: true, contact: null });
  assert.equal(arcsAt(plain.calls, 290, 204).length, 0);
  // a thrust's short path stays the ring, with no disc
  const ring = recorder();
  Hud.draw(ring, { width: W, height: H, points: [{ x: 300, y: 200 }, { x: 305, y: 202 }], lines: [], reach: true, contact: null, head: { x: 304, y: 201, r: 12 } });
  assert.equal(arcsAt(ring.calls, 305, 202).length, 1);
  assert.equal(arcsAt(ring.calls, 304, 201).length, 0);
});

// --- the shield's own attacks (stage 3D-3, Task 9) ---

test("a_shield_hand_swings_the_shields_rows", async () => {
  const { ARMS: TOOL } = await import("../tools/record-clash-lines.mjs");
  for (const id of ["round-shield", "kite-shield"]) for (const [shieldHand, other] of [["left", "right"], ["right", "left"]]) {
    // the shield in one hand, the sword in the other (the clone's start)
    const holds = new Map([[`2:${shieldHand === "left" ? 0 : 1}`, { item: 8, weapon: id }], [`2:${other === "left" ? 0 : 1}`, { item: 2, weapon: "broadsword" }]]);
    for (const kind of KINDS) {
      const s = Weapons.swingFor(TOOL, holds, 2, kind, shieldHand);
      assert.ok(s, `${id} ${shieldHand} ${kind}`);
      assert.equal(s.weapon, id);
      assert.equal(s.row, TOOL.weapons[id]);
      assert.equal(s.def, TOOL.attacks[`${id}/${kind}`]);
      assert.equal(s.attack, kind);
      assert.equal(s.hand, shieldHand);
      assert.equal(s.bare, false);
      // the swing it makes is the shield's own
      const v = Attack.variant({ fwd: 1, side: 0, ground: true, boost: null }, Attack.style(s.row, s.grip), kind);
      assert.equal(v, kind === "heavy" ? "rim" : "shove");
      const sw = Attack.wield(Attack.start(s.def, kind, v, 0, { pitch: 0 }), s.row, { hand: s.hand, grip: s.grip, paired: true });
      assert.equal(sw.style, "shield");
      assert.equal(sw.carry, "shield");
    }
    // the other hand still swings its sword
    assert.equal(Weapons.swingFor(TOOL, holds, 2, "light", other).weapon, "broadsword");
  }
});

test("the_hand_a_press_swings_with", async () => {
  // (main.js asked this of itself: Weapons.pressedHand)
  const { ARMS: TOOL } = await import("../tools/record-clash-lines.mjs");
  const both = { left: true, right: true };
  const pair = new Map([["1:0", { item: 8, weapon: "round-shield" }], ["1:1", { item: 1, weapon: "broadsword" }]]);
  assert.equal(Weapons.pressedHand(TOOL, pair, 1, { kind: "light", hand: "left" }, both), "left");
  assert.equal(Weapons.pressedHand(TOOL, pair, 1, { kind: "light", hand: "right" }, both), "right");
  // a weapon in two hands swings in its own hand whichever button
  const spear = new Map([["1:0", { item: 5, weapon: "spear" }], ["1:1", { item: 5, weapon: "spear" }]]);
  assert.equal(Weapons.pressedHand(TOOL, spear, 1, { kind: "light", hand: "left" }, both), "right");
  // that hand cannot: the press's own
  assert.equal(Weapons.pressedHand(TOOL, pair, 1, { kind: "light", hand: "left" }, { left: false, right: true }), "left");
});
