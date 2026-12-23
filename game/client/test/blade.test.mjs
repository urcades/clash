// The clever clone's blade (blade.js, stage 3E-2, design section 6): trying
// the blow, the owner's order of targets, which blow, a downed player,
// taking its chances, skill; and clone.blade 0 deciding exactly as before.
import test from "node:test";
import assert from "node:assert/strict";
import { rig, PLAYER, CLONE } from "../tools/record-strike-lines.mjs";
import { ARMS } from "../tools/record-clash-lines.mjs";
import { load } from "./load.mjs";

load(["rack.js", "wind.js", "mind.js", "crouch.js", "mortal.js", "bout.js", "feet.js", "blade.js"]);
const { Bout, Feet, Mind, Move, Blade } = window;
const holdsBy = (entries) => new Map(entries.map(([body, hand, item, weapon]) => [`${body}:${hand === "right" ? 1 : 0}`, { item, weapon }]));
const lcg = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const KNOBS = { light: 0.6, heavy: 0.25, charged: 0.15, pauseMin: 400, pauseMax: 900, chargeMs: 800, cloneRest: 200, cloneReady: 700, mind: 1, skill: 5, bold: 0.4 };
const ON = { ...KNOBS, blade: 1 };
function viewOf(mine, theirs = [["right", "broadsword"]], at = [0, 0, 1.2], you = {}, me = {}) {
  let n = 10;
  const ids = (list) => { const m = new Map(); return list.map(([h, w]) => [h, w, m.has(w) ? m.get(w) : (m.set(w, n), n++)]); }; // (one item in both hands: two-handed)
  const e = [...ids(mine).map(([h, w, i]) => [CLONE, h, i, w]), ...ids(theirs).map(([h, w, i]) => [PLAYER, h, i, w])];
  const self = { pos: at, yaw: Math.atan2(at[0], at[2]), posture: 0, caps: null, holds: holdsBy(e), arms: ARMS, radius: Move.BODY_RADIUS, ...me };
  const other = { id: PLAYER, pos: [0, 0, 0], yaw: Math.PI, posture: 0, caps: null, radius: Move.BODY_RADIUS, chest: 1.3, top: 1.8, ...you };
  return Bout.view(Bout.fighter(CLONE, PLAYER), true, self, other, [], rig);
}
const LOADOUTS = {
  sword: [["right", "broadsword"]], dagger: [["right", "dagger"]], "spear 2h": [["right", "spear"], ["left", "spear"]], "spear 1h": [["right", "spear"]],
  mace: [["right", "mace"]], "morning star": [["right", "morning-star"]], gloves: [["right", "gloves"], ["left", "gloves"]],
  "sword + shield": [["right", "broadsword"], ["left", "round-shield"]], "dagger + kite": [["right", "dagger"], ["left", "kite-shield"]],
  "mace + dagger": [["right", "mace"], ["left", "dagger"]], "shield alone": [["left", "round-shield"]], "buckler alone": [["left", "buckler"]], nothing: [],
};
// what the player shows, one per target of the order
const SCENES = {
  "guard low": { look: { guard: -1 } }, "knocked open": { look: { opened: true } }, "turned away": { yaw: 0 },
  "armed, no guard": {}, "guard high": { look: { guard: 1 } }, "guard mid": { look: { guard: 0 } },
  shield: { theirs: [["right", "broadsword"], ["left", "round-shield"]], look: { guard: 0 } },
  wounded: { theirs: [], look: { wounds: ["left-leg"] } }, limping: { theirs: [], look: { limp: "right" } }, "nothing open": { theirs: [] },
};
const sceneView = (L, sc) => viewOf(L, sc.theirs || [["right", "broadsword"]], [0, 0, 1.2], { look: sc.look || {}, ...(sc.yaw !== undefined ? { yaw: sc.yaw } : {}) });
const strikeOf = (v) => Feet.strike(v.self.reach, v.self.radius + v.other.radius);

// Feet.decide with clone.blade off (and not told), recorded at a9357aa
// before the blade (and again when the swings were reworked, PR 262: its
// reach moved by under a millimetre): four frames of five views (sword near, spear aside,
// dagger close, a downed player, mace off to the side), seed 7.
const BEFORE = [{"goal":[0.52083994383337,1.426847359068032],"face":0,"attack":null,"take":null,"crouch":false,"resting":false,"pace":0.6,"intent":"hold","mode":"fight"},{"goal":[0.52083994383337,1.426847359068032],"face":0,"attack":null,"take":null,"crouch":false,"resting":false,"pace":0.6,"intent":"hold","mode":"fight"},{"goal":[0,0.9232554444977767],"face":0,"attack":null,"take":null,"crouch":false,"resting":false,"pace":null,"intent":"in","mode":"fight"},{"goal":[0,0.9232554444977767],"face":0,"attack":null,"take":null,"crouch":false,"resting":false,"pace":null,"intent":"in","mode":"fight"},{"goal":[0.17225212975499893,1.5091377793185856],"face":0.4636476090008061,"attack":{"kind":"light","holdMs":0,"height":1.3,"hand":"right"},"take":null,"crouch":false,"resting":false,"pace":null,"intent":"hold","mode":"fight"},{"goal":[0.17225212975499893,1.5091377793185856],"face":0.4636476090008061,"attack":{"kind":"light","holdMs":0,"height":1.3,"hand":"right"},"take":null,"crouch":false,"resting":false,"pace":null,"intent":"hold","mode":"fight"},{"goal":[0.5010925735058592,1.0021851470117185],"face":0.4636476090008061,"attack":{"kind":"light","holdMs":345.4910438135267,"height":1.3,"hand":"right"},"take":null,"crouch":false,"resting":false,"pace":null,"intent":"in","mode":"fight"},{"goal":[0.5010925735058592,1.0021851470117185],"face":0.4636476090008061,"attack":{"kind":"light","holdMs":0,"height":1.3,"hand":"right"},"take":null,"crouch":false,"resting":false,"pace":null,"intent":"in","mode":"fight"},{"goal":[-0.52083994383337,1.426847359068032],"face":0,"attack":null,"take":null,"crouch":false,"resting":false,"pace":null,"intent":"hold","mode":"fight"},{"goal":[-0.52083994383337,1.426847359068032],"face":0,"attack":null,"take":null,"crouch":false,"resting":false,"pace":null,"intent":"hold","mode":"fight"},{"goal":[0,0.5150043651185195],"face":0,"attack":null,"take":null,"crouch":false,"resting":false,"pace":null,"intent":"in","mode":"fight"},{"goal":[0,0.5150043651185195],"face":0,"attack":null,"take":null,"crouch":false,"resting":false,"pace":null,"intent":"in","mode":"fight"},{"goal":[0,0.8968767175121262],"face":-0.45,"attack":null,"take":null,"crouch":true,"resting":false},{"goal":[0,0.8968767175121262],"face":-0.45,"attack":null,"take":null,"crouch":true,"resting":false},{"goal":[0,0.8968767175121262],"face":-0.45,"attack":null,"take":null,"crouch":true,"resting":false},{"goal":[0,0.8968767175121262],"face":-0.45,"attack":null,"take":null,"crouch":true,"resting":false},{"goal":[1.074050192768421,1.074050192768421],"face":0.7853981633974483,"attack":null,"take":null,"crouch":false,"resting":false,"pace":1,"intent":"hold","mode":"fight"},{"goal":[1.074050192768421,1.074050192768421],"face":0.7853981633974483,"attack":null,"take":null,"crouch":false,"resting":false,"pace":1,"intent":"hold","mode":"fight"},{"goal":[0.5647307697497016,0.5647307697497016],"face":0.7853981633974483,"attack":null,"take":null,"crouch":false,"resting":false,"pace":null,"intent":"in","mode":"fight"},{"goal":[0.5647307697497016,0.5647307697497016],"face":0.7853981633974483,"attack":null,"take":null,"crouch":false,"resting":false,"pace":null,"intent":"in","mode":"fight"}];
test("blade_off_decides_exactly_as_before", () => {
  for (const blade of [0, undefined]) {
    const out = [];
    for (const [w, pp, extra] of [["broadsword", [0, 0, 1.6], {}], ["spear", [0.5, 0, 1.0], {}], ["dagger", [0, 0, 0.7], {}], ["broadsword", [0, 0, 1.2], { posture: 3, centre: [0, 0.25, 0], head: [0.8, 0.2, 0] }], ["mace", [2, 0, 2], { yaw: 0 }]]) {
      const v = viewOf([["right", w]], [["right", "broadsword"]], pp, extra);
      const K = { ...KNOBS, blade }, rng = lcg(7), m = Mind.create(), f = Feet.create();
      for (const now of [0, 800, 2600, 4000]) out.push(Feet.decide(f, m, v, K, now, rng));
    }
    assert.deepEqual(JSON.parse(JSON.stringify(out)), BEFORE);
  }
});

test("trying_the_blow_uses_the_games_own_swing_and_never_throws_one_that_cannot_land", () => {
  const v = viewOf(LOADOUTS.sword);
  // the sword's stab meets a spot at chest height 0.85 m ahead, not one 2 m ahead
  assert.ok(Bout.trial(v.self.blade, "light", "stab", 1.3, 0.85) <= Blade.HIT);
  assert.ok(Bout.trial(v.self.blade, "light", "stab", 1.3, 2.0) > Blade.HIT);
  // every loadout, every scene: a plan whose blow, tried again, meets its part
  for (const [name, L] of Object.entries(LOADOUTS)) for (const [sn, sc] of Object.entries(SCENES)) {
    const w = sceneView(L, sc), p = Blade.plan(w, ON, () => 0, strikeOf(w));
    assert.ok(p, `${name} / ${sn}: a blow`);
    assert.ok(p.stand <= Math.max(strikeOf(w), w.self.reach) + 1e-9 && p.stand >= Math.min(strikeOf(w), w.self.radius + w.other.radius) - 1e-9, `${name} / ${sn}: from where it can stand`);
  }
});

test("the_order_of_targets_is_the_owners_with_its_conditions", () => {
  const first = (sc) => Blade.targets(Blade.seen(sceneView(LOADOUTS.sword, sc)))[0];
  assert.equal(first(SCENES["guard low"]).part, "neck");
  assert.equal(first(SCENES["knocked open"]).part, "neck");
  assert.equal(first(SCENES["turned away"]).part, "back");
  assert.equal(first(SCENES["armed, no guard"]).part, "right-hand");
  assert.equal(first(SCENES["guard high"]).part, "right-hand");
  // unarmed: what the guard leaves, the wound, the limp, the chest
  const unarmed = (look) => Blade.targets(Blade.seen(viewOf(LOADOUTS.sword, [], [0, 0, 1.2], { look })));
  // (fix-ups 3: bare fists raised before the brow turn no cut at the head,
  // Blade.COVER; a round shield raised high covers it, and the chest round
  // its edge, against every blow, leaving the legs)
  assert.equal(unarmed({ guard: 1 })[0].part, "head");
  const roundHigh = Blade.targets(Blade.seen(viewOf(LOADOUTS.sword, [["left", "round-shield"]], [0, 0, 1.2], { look: { guard: 1 } })));
  assert.equal(roundHigh.find((t) => !t.guarded).part, "right-leg");
  assert.equal(unarmed({ guard: -1 })[0].part, "neck");
  assert.equal(unarmed({ wounds: ["left-leg"] })[0].part, "left-leg");
  assert.equal(unarmed({ limp: "right" })[0].part, "right-leg");
  assert.equal(unarmed({})[0].part, "chest");
  // a shield: round its edge, on the side away from it
  const sh = Blade.targets(Blade.seen(viewOf(LOADOUTS.sword, [["left", "round-shield"]], [0, 0, 1.2], { look: { guard: 0 } })));
  assert.equal(sh[0].say, "round your shield");
  assert.ok(sh[0].side > 0);
  // gloves cannot be disarmed
  assert.ok(!Blade.targets(Blade.seen(viewOf(LOADOUTS.sword, LOADOUTS.gloves))).some((t) => t.id === "disarm"));
  // the chosen target is the first whose condition holds that a blow reaches
  const p = Blade.plan(sceneView(LOADOUTS.sword, SCENES["guard low"]), ON, () => 0, 0.923);
  assert.equal(p.target, "neck");
  // a guarded target is taken only after the open ones: the chest under a
  // sword's mid guard (fix-ups 3: bare hands at the chin do not cover it)
  // (fix-ups 3: against the cut; a thrust it does not turn, Blade.COVER)
  const midSeen = Blade.seen(viewOf(LOADOUTS.sword, [["right", "broadsword"]], [0, 0, 1.2], { look: { guard: 0 } }));
  const chest = Blade.targets(midSeen).find((t) => t.part === "chest");
  assert.ok(Blade.guarded(midSeen, chest.f, chest.side, "slash") && !Blade.guarded(midSeen, chest.f, chest.side, "stab"));
  const bare = Blade.seen(viewOf(LOADOUTS.sword, [], [0, 0, 1.2], { look: { guard: 0 } }));
  assert.ok(!Blade.guarded(bare, chest.f, chest.side, "slash"));
});

// (fix-ups 3, call 4) What it reads as open is what the guard's item really
// covers (Blade.COVER, measured: test/guard-cover.test.mjs): from the front
// only, the shins and the back always open, the knees too (no guard yet
// comes below the hips but a shield's, to 0.59 m).
test("it_aims_at_what_the_guard_really_leaves_open", () => {
  const seenAs = (theirs, look, extra = {}) => Blade.seen(viewOf(LOADOUTS.sword, theirs, [0, 0, 1.2], { look, ...extra }));
  const sword = [["right", "broadsword"]];
  // the family it sees: the sword's, two hands', the spear's, a shield's row
  assert.equal(seenAs(sword, {}).family, "blade");
  assert.equal(seenAs([["right", "broadsword"], ["left", "broadsword"]], {}).family, "blade2");
  assert.equal(seenAs([["right", "spear"], ["left", "spear"]], {}).family, "spear");
  assert.equal(seenAs([["right", "broadsword"], ["left", "kite-shield"]], {}).plate, "kite-shield");
  for (const [theirs, name] of [[sword, "sword"], [[["right", "spear"], ["left", "spear"]], "spear"], [[["right", "broadsword"], ["left", "round-shield"]], "round"], [[["right", "dagger"], ["left", "kite-shield"]], "kite"]]) {
    for (const guard of [-1, -0.5, 0, 0.5, 1]) {
      const s = seenAs(theirs, { guard }), ts = Blade.targets(s);
      // the shins: open to some blow but behind a shield held low
      const shin = ts.find((x) => x.part === "right-shin");
      if (name === "kite" || (name === "round" && guard === -1)) assert.ok(!shin, `${name} at ${guard}: shins covered`);
      else assert.ok(shin && !shin.guarded, `${name} at ${guard}: shins open`);
      // nor anything from behind
      assert.ok(!Blade.targets({ ...s, turned: true }).some((t) => t.guarded), `${name} at ${guard}: nothing guarded from behind`);
    }
  }
  // the back, turned away, is open whatever is raised
  const back = Blade.targets(seenAs(sword, { guard: 0 }, { yaw: 0 })).find((t) => t.part === "back");
  assert.ok(back && !back.guarded);
  // a sword's low guard turns the cut from the shins to the thighs (its
  // blade out high on the left, where the cut comes in), not a level cut
  // there nor the cut at the head; its high one the cut at the head, not at the thighs
  const sLow = seenAs(sword, { guard: -1 }), sHigh = seenAs(sword, { guard: 1 }), at = (s, id, v) => Blade.guarded(s, Blade.PARTS[id][0], Blade.PARTS[id][1], v);
  for (const id of ["right-shin", "right-knee", "right-leg"]) assert.ok(at(sLow, id, "slash") && !at(sLow, id, "sweep"), id);
  assert.ok(!at(sLow, "head", "slash") && at(sHigh, "head", "slash") && !at(sHigh, "right-leg", "slash"));
  const low = Blade.targets(sLow);
  assert.ok(!low.find((t) => t.part === "head").guarded);
  // the weapon hand is aimed at where the guard holds it: a sword's mid
  // guard before the belly near the middle, at the foot of the blade (the
  // fingers show: open); behind a raised shield (the weapon carried) guarded
  const hand = Blade.targets(seenAs(sword, { guard: 0 })).find((t) => t.part === "right-hand");
  assert.ok(Math.abs(hand.h - 1.03) < 0.03 && Math.abs(hand.side) < 0.05 && !hand.guarded, JSON.stringify(hand));
  const shielded = Blade.targets(seenAs([["right", "broadsword"], ["left", "round-shield"]], { guard: 0 }));
  assert.ok(shielded.find((t) => t.part === "right-hand").guarded);
  // a round shield held low turns every standing blow aimed from the
  // shins to the hips (its blows come in over it): it goes over it, round
  // its edge and at the head; a sword held low leaves the legs to a level
  // cut and a thrust
  const lowShield = Blade.targets(seenAs([["right", "broadsword"], ["left", "round-shield"]], { guard: -1 }));
  assert.deepEqual(lowShield.filter((t) => t.rank === 3 && !t.guarded).map((t) => t.part), ["chest", "head"]);
  assert.deepEqual(low.filter((t) => t.rank === 3 && !t.guarded).map((t) => t.part), ["head", "right-leg", "right-knee", "right-shin"]);
});

test("which_blow_spear_thrusts_shield_shoves_gloves_punch_heavy_only_with_time_and_wind", () => {
  const sp = Blade.plan(sceneView(LOADOUTS["spear 2h"], SCENES["armed, no guard"]), ON, () => 0, 1.12);
  assert.match(sp.variant, /thrust|jab/);
  const sh = Blade.plan(sceneView(LOADOUTS["shield alone"], SCENES["nothing open"]), ON, () => 0, 0.6);
  assert.match(sh.variant, /shove|rim/);
  const gl = Blade.plan(sceneView(LOADOUTS.gloves, SCENES["nothing open"]), ON, () => 0, 0.6);
  assert.match(gl.variant, /jab|straight|hook/);
  // no opening: light; knocked open with wind: heavy where one reaches; winded: light
  assert.equal(Blade.plan(sceneView(LOADOUTS.sword, SCENES["armed, no guard"]), ON, () => 0, 0.923).kind, "light");
  assert.equal(Blade.plan(sceneView(LOADOUTS.sword, SCENES["knocked open"]), ON, () => 0, 0.923).kind, "heavy");
  const tired = viewOf(LOADOUTS.sword, [["right", "broadsword"]], [0, 0, 1.2], { look: { opened: true } }, { wind: 400 });
  assert.equal(Blade.plan(tired, ON, () => 0, 0.923).kind, "light");
  // a charge only at an opening that lasts (a body down: blade's downed tests), not a brief one
  // (knocked open), nor a back turned that may walk off in the charge's time (clone fix 1)
  assert.equal(Blade.plan(sceneView(LOADOUTS.sword, SCENES["knocked open"]), ON, () => 0, 0.923).holdMs, 0);
  const back = Blade.plan(sceneView(LOADOUTS.sword, SCENES["turned away"]), ON, () => 0, 0.923);
  assert.equal(back.target, "back");
  assert.equal(back.holdMs, 0);
  // a low target the spear cannot reach standing: from a crouch
  // (behind a round shield held high: fix-ups 3)
  const low = Blade.plan(viewOf(LOADOUTS["spear 2h"], [["left", "round-shield"]], [0, 0, 1.2], { look: { guard: 1 } }), ON, () => 0, 1.12);
  assert.equal(low.target, "right-leg");
  assert.equal(low.crouch, true);
});

test("a_downed_player_is_struck_from_the_side_or_stood_off", () => {
  const down = { posture: 3, centre: [0, 0.25, 0], head: [0.8, 0.2, 0] };
  const sw = viewOf(LOADOUTS.sword, [["right", "broadsword"]], [0, 0, 1.2], down);
  const d = Blade.downed(sw, ON, () => 0, strikeOf(sw));
  assert.ok(d && d.goal);
  // across the body (its axis runs along x): the goal is off to the side in z
  assert.ok(Math.abs(d.goal[1]) > Math.abs(d.goal[0] - 0.5) && d.goal[1] > 0.3);
  assert.match(d.say, /finishing you/);
  // the dagger and the spear in two hands throw the finishing plunge,
  // crouched, from the side (the spear in one hand comes no lower than
  // some 0.23 m: not near enough the neck of this body)
  for (const L of [LOADOUTS.dagger, LOADOUTS["spear 2h"]]) {
    const v = viewOf(L, [["right", "broadsword"]], [0, 0, 1.2], down);
    const p = Blade.downed(v, ON, () => 0, strikeOf(v));
    assert.ok(p && p.goal, JSON.stringify(L));
    assert.equal(p.variant, "crouch-plunge", JSON.stringify(L));
    assert.equal(p.crouch, true);
    assert.match(p.say, /finishing you/);
  }
  // the gloves stamp on it
  const g = viewOf(LOADOUTS.gloves, [["right", "broadsword"]], [0, 0, 1.2], down);
  const st = Blade.downed(g, ON, () => 0, strikeOf(g));
  assert.ok(st && st.goal);
  assert.equal(st.variant, "stomp");
  assert.equal(st.crouch, true);
});

test("taking_its_chances_a_weakened_player_is_pressed", () => {
  assert.equal(Blade.weakness(Blade.seen(sceneView(LOADOUTS.sword, SCENES["armed, no guard"]))), 0);
  assert.equal(Blade.weakness(Blade.seen(sceneView(LOADOUTS.sword, { theirs: [], yaw: 0 }))), 2); // (unarmed, turned away)
  // swinging at a twice-weakened player it stays in; at a whole one it steps out
  for (const [theirs, yaw, phase] of [[[["right", "broadsword"]], Math.PI, "out"], [[], 0, "in"]]) {
    const v = viewOf(LOADOUTS.sword, theirs, [0, 0, 1.2], { yaw }, {});
    v.self.swinging = true;
    const f = Feet.create();
    Feet.decide(f, Mind.create(), v, ON, 100, () => 0.5);
    assert.equal(f.phase, phase);
  }
  // and holds nearer: its margin with two weakenings (bold 0.8) below a whole player's
  assert.ok(Feet.dials({ ...ON, bold: 0.8 }).margin < Feet.dials(ON).margin);
});

test("skill_reading_and_aim", () => {
  const v = sceneView(LOADOUTS.sword, SCENES["guard low"]);
  const at = (skill, u) => { let i = 0; const seq = [u, 0.5]; return Blade.plan(v, { ...ON, skill }, () => seq[i++ % 2], 0.923); };
  // reading 0.5 at skill 0: a draw of 0.6 takes the next one down; 0.95 at skill 10 takes the best
  assert.notEqual(at(0, 0.6).target, "neck");
  assert.equal(at(10, 0.6).target, "neck");
  // aim: at most 120 mm off at skill 0, 20 mm at 10
  const h0 = Blade.plan(v, { ...ON, skill: 10 }, () => 0.5, 0.923).height;
  for (const [skill, most] of [[0, 0.12], [10, 0.02]]) for (const u of [0, 0.999]) {
    const seq = [0.1, u]; let i = 0;
    assert.ok(Math.abs(Blade.plan(v, { ...ON, skill }, () => seq[i++ % 2], 0.923).height - h0) <= most + 1e-9);
  }
});

test("the_feet_step_in_to_the_blades_stand_and_its_blow_carries_its_movement", () => {
  const v = viewOf(LOADOUTS["spear 2h"], [["right", "broadsword"]], [0, 0, 1.1]);
  const f = Feet.create(), m = Mind.create();
  let out;
  for (const now of [0, 3000, 3016]) out = Feet.decide(f, m, v, ON, now, () => 0);
  assert.equal(f.phase, "in");
  assert.ok(f.blow && out.say);
  assert.ok(out.attack, "a blow from its stand");
  assert.deepEqual(Object.keys(out.attack).sort(), ["hand", "height", "holdMs", "kind", "move", "target"]);
});

test("the_choice_runs_when_a_step_in_is_decided_not_every_frame_and_is_cheap", () => {
  const plan = Blade.plan;
  let calls = 0;
  Blade.plan = (...a) => { calls++; return plan(...a); };
  try {
    const v = viewOf(LOADOUTS.sword, [["right", "broadsword"]], [0, 0, 1.6]);
    const f = Feet.create(), m = Mind.create();
    for (let now = 0; now < 5000; now += 16) Feet.decide(f, m, v, ON, now, lcg(3));
    assert.ok(calls <= 3, `${calls} choices in 312 frames`);
  } finally { Blade.plan = plan; }
  const v = sceneView(LOADOUTS["sword + shield"], SCENES.shield);
  Blade.plan(v, ON, () => 0, 0.923);
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) Blade.plan(v, ON, () => 0, 0.923);
  const ms = (performance.now() - t0) / 200;
  assert.ok(ms < 2, `${ms.toFixed(3)} ms a choice (warm)`);
});
