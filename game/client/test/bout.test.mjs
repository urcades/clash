// The strike glue lifted out of main.js (bout.js): a fighter's record, the
// bodies it may hit, and the strike line it builds. The player's lines are
// pinned by fixtures/player-strike-lines.json, recorded from the code before
// bout.js by tools/record-strike-lines.mjs (whose scene this reuses).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { rig, VOXEL_MM, PLAYER, CLONE, PATH_SAMPLES, CASES, US, cloneScene, playerScene } from "../tools/record-strike-lines.mjs";
import { load } from "./load.mjs";
import { ARMS as TOOL_ARMS } from "../tools/record-clash-lines.mjs"; // (the tools' rows: the shields, stage 3D-3)

load(["bout.js", "bow.js"]); // (the rest is loaded by the recording tool)
const { Bout, Cut, Pieces } = window;

const recorded = JSON.parse(fs.readFileSync(new URL("./fixtures/player-strike-lines.json", import.meta.url), "utf8"));

// The player's fighter for case `c` at `u`, and its env against the clone.
function player(c, u, clone) {
  const p = playerScene(c, u), f = Bout.fighter(PLAYER, CLONE);
  Object.assign(f, { swing: p.swing, root: p.root, angles: p.angles, position: p.position, velocity: p.velocity, paints: true });
  const env = {
    rig, bodies: [clone.body], target: (v) => (v.id === CLONE ? clone.target() : null),
    voxelMm: VOXEL_MM, thrustCos: Cut.THRUST_COS, pathSamples: PATH_SAMPLES,
  };
  return { f, env, now: p.now, weapon: p.weapon };
}

test("the_players_strike_lines_are_unchanged", () => {
  const clone = cloneScene();
  let n = 0;
  for (const c of CASES) for (const u of US) {
    const key = `${c.name}|${u}`, { f, env, now, weapon } = player(c, u, clone);
    const out = Bout.strikeLine(f, env, now, weapon, u, u === 0);
    assert.ok(out, key);
    assert.equal(out.line, recorded[key], key);
    assert.deepEqual(out.targets.map((t) => t.body), [CLONE], key);
    n++;
  }
  assert.equal(n, Object.keys(recorded).length);
});

test("a_strike_line_mutates_nothing_it_is_given", () => {
  const clone = cloneScene(), { f, env, now, weapon } = player(CASES[0], 0, clone);
  const swing = JSON.stringify(f.swing), root = JSON.stringify(f.root);
  const before = { ...f };
  const out = Bout.strikeLine(f, env, now, weapon, 0, true);
  assert.equal(JSON.stringify(f.swing), swing);
  assert.equal(JSON.stringify(f.root), root);
  assert.deepEqual({ ...f }, before);
  // and what the cut takes of it: from the first contact sample on
  assert.equal(out.samples.length, PATH_SAMPLES);
  assert.equal(out.uAt, 0);
  assert.equal(out.uEnd, 1);
  assert.equal(out.charge, 0);
  assert.equal(out.blunt, false);
  assert.equal(out.travel.length, 3);
  assert.equal(out.at.length, 3);
});

test("a_fighter_never_targets_itself", () => {
  const body = (id) => ({ id });
  const all = [body(CLONE), body(PLAYER), body(Pieces.FIRST_LOOSE), body(Pieces.FIRST_LOOSE + 1), body(Pieces.FIRST_LOOSE + 2)];
  // (a kind-1 piece can be struck; an item, kind 2, cannot; one with no record cannot)
  const kinds = new Map([[Pieces.FIRST_LOOSE, 1], [Pieces.FIRST_LOOSE + 1, 2]]);
  const kindOf = (id) => kinds.get(id);
  const ids = (f) => Bout.placed(all, f, kindOf).map((v) => v.id);
  assert.deepEqual(ids(Bout.fighter(CLONE, PLAYER)), [PLAYER, Pieces.FIRST_LOOSE]);
  assert.deepEqual(ids(Bout.fighter(PLAYER, CLONE)), [CLONE, Pieces.FIRST_LOOSE]);
});

test("no_target_in_reach_is_null", () => {
  const clone = cloneScene();
  // the sword's light from 4 m away: nothing in reach
  const { f, env, now, weapon } = player({ ...CASES[0], dist: 4 }, 0, clone);
  assert.equal(Bout.strikeLine(f, env, now, weapon, 0, true), null);
  // and in reach, but nothing it may strike there (the target says none)
  const near = player(CASES[0], 0, clone);
  assert.equal(Bout.strikeLine(near.f, { ...near.env, target: () => null }, near.now, near.weapon, 0, true), null);
});

test("a_fighter_starts_with_nothing_running", () => {
  const f = Bout.fighter(CLONE, PLAYER);
  assert.equal(f.id, CLONE);
  assert.equal(f.other, PLAYER);
  assert.equal(f.swing, null);
  assert.equal(f.early, null);
  assert.equal(f.seq, 0);
  assert.equal(f.cut, null);
  assert.deepEqual(f.grasp, { left: true, right: true });
  assert.equal(f.locked, false);
  assert.equal(f.crumpled, false);
  assert.equal(f.paints, false);
});

// --- replies by owner, held results by the struck body (task 3) ---

load(["mortal.js"]); // (Mortal.TEST, quietRefusal)

// Fighters `fp` (the player) and `fc` (the clone), each with a pending cut
// of a running swing numbered `id` (a cut as main.js's beginCut makes it).
function twoCuts(now = 1000) {
  const cutOf = (f, id) => {
    f.seq = id;
    f.swing = { id, t0: now - 10, stoppedAt: null, pause: null };
    f.cut = { swing: f.swing, q: Cut.pending(), other: f.other, targets: new Set([f.other]), pending: true, replyAt: null, uAt: 0, uEnd: 1 };
    return f;
  };
  return [cutOf(Bout.fighter(PLAYER, CLONE), 3), cutOf(Bout.fighter(CLONE, PLAYER), 3)];
}

test("a_clone_reply_never_touches_the_players_swing", () => {
  const [fp, fc] = twoCuts(), fighters = [fp, fc];
  const replies = Cut.replies();
  // both swings are number 3: only the owner tells them apart
  Cut.sent(replies, Bout.tag(fc));
  Cut.sent(replies, Bout.tag(fp));
  assert.notEqual(Bout.key(Bout.tag(fc)), Bout.key(Bout.tag(fp)));
  const t = Cut.answered(replies);
  assert.deepEqual(t, { owner: CLONE, id: 3 });
  assert.equal(Bout.cutFor(fp, t), null);
  // (the swing is past its active stage: not stopped, whoever owns it)
  const c = Bout.answer(fighters, t, { stoppedPm: -1, pieces: [Pieces.FIRST_LOOSE + 4] }, 1000, 60);
  assert.equal(c, fc.cut);
  assert.equal(fc.cut.pending, false);
  assert.equal(fc.cut.replyAt, 1000);
  assert.deepEqual(fc.cut.q.freed, [Pieces.FIRST_LOOSE + 4]);
  // the player's cut and swing untouched
  assert.equal(fp.cut.pending, true);
  assert.equal(fp.cut.replyAt, null);
  assert.deepEqual(fp.cut.q.freed, []);
  assert.equal(fp.swing.stoppedAt, null);
  assert.equal(fp.swing.pause, null);
  // and the player's reply, next, is the player's
  const t2 = Cut.answered(replies);
  assert.equal(Bout.answer(fighters, t2, { stoppedPm: -1, pieces: [] }, 1010, 60), fp.cut);
  assert.equal(fp.cut.pending, false);
  // a reply for a cut already answered (or a swing long gone) answers nothing
  assert.equal(Bout.answer(fighters, t2, { stoppedPm: -1, pieces: [] }, 1020, 60), null);
  assert.equal(Bout.answer(fighters, { owner: CLONE, id: 2 }, { stoppedPm: -1, pieces: [] }, 1020, 60), null);
  assert.equal(Bout.answer(fighters, null, { stoppedPm: -1, pieces: [] }, 1020, 60), null);
});

test("a_clone_reply_stops_only_the_clones_swing", () => {
  // the hit pause applies to whoever's swing struck
  const [fp, fc] = twoCuts(), now = 1000;
  for (const f of [fp, fc]) Object.assign(f.swing, { windup: 100, active: 200, recover: 300, t0: now - 150, kind: "light" });
  const c = Bout.answer([fp, fc], Bout.tag(fc), { stoppedPm: 500, pieces: [] }, now, 60);
  assert.equal(c, fc.cut);
  assert.ok(fc.swing.stoppedAt !== null);
  assert.deepEqual(fc.swing.pause, { from: now, until: now + 60 });
  assert.equal(fp.swing.stoppedAt, null);
  assert.equal(fp.swing.pause, null);
});

test("held_results_go_by_the_struck_body", () => {
  const [fp, fc] = twoCuts(), h = Bout.held();
  const piece = Pieces.FIRST_LOOSE + 1;
  // the player's cut alone: the clone is held, the player is not
  assert.equal(Bout.holding(h, [fp.cut], CLONE), true);
  assert.equal(Bout.holding(h, [fp.cut], PLAYER), false);
  // the clone's cut names the player: held only while it runs
  assert.equal(Bout.holding(h, [fp.cut, fc.cut], PLAYER), true);
  assert.equal(Bout.holding(h, [fc.cut], PLAYER), true);
  assert.equal(Bout.holding(h, [fc.cut], CLONE), false);
  assert.equal(Bout.holding(h, [], PLAYER), false);
  assert.equal(Bout.holding(h, [], CLONE), false);
  // a new piece comes from the player: the clone's cut holds it, not the player's
  assert.equal(Bout.holderOf([fp.cut, fc.cut], piece, PLAYER), fc.cut);
  assert.equal(Bout.holderOf([fp.cut, fc.cut], piece, CLONE), fp.cut);
  assert.equal(Bout.holding(h, [fp.cut], piece, PLAYER), false);
  // a piece already moving: only a cut that named it
  assert.equal(Bout.holding(h, [fp.cut, fc.cut], piece, null), false);
  fp.cut.targets.add(piece);
  assert.equal(Bout.holderOf([fc.cut, fp.cut], piece, null), fp.cut);
  assert.equal(Bout.holderOf([fc.cut, fp.cut], piece, PLAYER), fp.cut, "named beats the origin");
  // a new piece whose origin is not known yet: no cut here (it waits for its record: routeEarly)
  assert.equal(Bout.holderOf([fp.cut, fc.cut], piece + 1, undefined), null);
  assert.equal(Bout.holderOf([], piece + 1, undefined), null);
  // whose eyes and hands wait
  assert.deepEqual([...Bout.heldBodies([fp.cut])], [CLONE]);
  assert.deepEqual([...Bout.heldBodies([fp.cut, fc.cut])].sort(), [PLAYER, CLONE].sort());
  assert.equal(Bout.heldBodies([]).size, 0);
  // and a cut strikes its fighter's other body before anything is sent
  fc.cut.targets = new Set();
  assert.equal(Bout.strikes(fc.cut, PLAYER), true);
});

test("whole_arena_frames_wait_for_the_last_cut", () => {
  const [fp, fc] = twoCuts(), h = Bout.held();
  const wounds = [{ body: CLONE }], breaks = [{ body: PLAYER }];
  h.wounds = wounds;
  h.breaks = breaks;
  Bout.keepCaps(h, CLONE, { caps: 7 });
  Bout.keepCaps(h, PLAYER, { caps: 5 });
  h.eyes = new Map([[CLONE, { until: [1, 0] }], [PLAYER, null]]);
  assert.equal(Bout.lastCut([fp.cut, fc.cut]), false);
  assert.equal(Bout.lastCut([fc.cut]), false);
  assert.equal(Bout.lastCut([]), true);
  // the player's cut ends first: the clone's caps and eyes come, not the
  // player's (the clone's cut still strikes it), not the whole-arena frames
  const first = Bout.release(h, [fc.cut], fp.cut);
  assert.deepEqual(first.caps, [[CLONE, { caps: 7 }]]);
  assert.deepEqual([...first.eyes], [[CLONE, { until: [1, 0] }]]);
  assert.equal(first.wounds, null);
  assert.equal(first.breaks, null);
  // then the clone's: the player's, and the frames
  const last = Bout.release(h, [], fc.cut);
  assert.deepEqual(last.caps, [[PLAYER, { caps: 5 }]]);
  assert.deepEqual([...last.eyes], [[PLAYER, null]]);
  assert.equal(last.wounds, wounds);
  assert.equal(last.breaks, breaks);
  assert.equal(h.wounds, null);
  assert.equal(h.breaks, null);
  // nothing twice
  const again = Bout.release(h, [], fc.cut);
  assert.deepEqual(again.caps, []);
  assert.equal(again.eyes.size, 0);
  assert.equal(again.wounds, null);
});

test("caps_kept_for_a_body_come_back_once", () => {
  const h = Bout.held();
  assert.equal(Bout.takeCaps(h, PLAYER), undefined);
  Bout.keepCaps(h, PLAYER, { caps: 1 });
  Bout.keepCaps(h, PLAYER, { caps: 2 }); // (the latest stands)
  Bout.keepCaps(h, CLONE, { caps: 3 });
  assert.deepEqual(Bout.takeCaps(h, PLAYER), { caps: 2 });
  assert.equal(Bout.takeCaps(h, PLAYER), undefined);
  assert.deepEqual(Bout.takeCaps(h, CLONE), { caps: 3 });
  assert.equal(Bout.takeCaps(h, CLONE), undefined);
});

test("a_refused_clone_strike_is_quiet_and_leaves_the_player_alone", () => {
  const [fp, fc] = twoCuts(), replies = Cut.replies();
  Cut.sent(replies, Bout.tag(fc));
  const message = "strike: too soon after the last";
  const t = Cut.refused(replies, message);
  assert.equal(Bout.refuse([fp, fc], t), fc.cut);
  assert.equal(fc.cut.pending, false);
  assert.equal(fp.cut.pending, true);
  assert.equal(fp.swing.stoppedAt, null);
  assert.equal(Bout.refusal(t, message, PLAYER), "quiet");
  // the player's own: shown, unless it is one sent before it heard it could not strike
  assert.equal(Bout.refusal(Bout.tag(fp), message, PLAYER), "shown");
  assert.equal(Bout.refusal(Bout.tag(fp), "strike: body 1 is dead", PLAYER), "quiet");
  assert.equal(Bout.refusal(Bout.tag(fp), "strike: not holding anything", PLAYER), "quiet");
  // the test strike, and an error answering no strike
  assert.equal(Bout.refusal(Bout.testTag(), message, PLAYER), "test");
  assert.equal(Bout.isTest(Bout.testTag()), true);
  assert.equal(Bout.isTest({ owner: CLONE, id: Mortal.TEST }), false);
  assert.equal(Bout.refusal(null, message, PLAYER), "shown");
  assert.equal(Bout.refuse([fp, fc], null), null);
});

test("closing_the_socket_forgets_both_cuts", () => {
  const [fp, fc] = twoCuts(), replies = Cut.replies();
  Cut.sent(replies, Bout.tag(fp));
  Cut.sent(replies, Bout.tag(fc));
  Bout.closed(replies, [fp, fc]);
  assert.equal(Cut.answered(replies), null);
  assert.equal(fp.cut.pending, false);
  assert.equal(fc.cut.pending, false);
  // a fighter with no cut is fine
  Bout.closed(replies, [Bout.fighter(PLAYER, CLONE)]);
});

test("a_cut_over_reveals_the_hands_no_cut_still_strikes", () => {
  const [fp, fc] = twoCuts();
  const g = Clone.holdsGate(new Map([[`${PLAYER}:1`, { item: 1 }], [`${CLONE}:1`, { item: 2 }]]));
  // both bodies let go while both cuts run
  Clone.holdsArrive(g, new Map(), true, Bout.heldBodies([fp.cut, fc.cut]));
  assert.equal(g.shown.size, 2);
  // the player's cut ends: the clone's hand empties, the player's waits
  Bout.revealHolds(g, Bout.heldBodies([fc.cut]));
  assert.deepEqual([...g.shown.keys()], [`${PLAYER}:1`]);
  Bout.revealHolds(g, Bout.heldBodies([]));
  assert.equal(g.shown.size, 0);
  assert.equal(g.waiting, null);
});

test("changes_for_an_unknown_piece_wait_for_its_record", () => {
  const [fp, fc] = twoCuts(), h = Bout.held(), piece = Pieces.FIRST_LOOSE + 7;
  // no record while a cut runs: they wait; with none running they apply at once (as before)
  assert.equal(Bout.waitsForRecord([fp.cut, fc.cut], piece, false), true);
  assert.equal(Bout.waitsForRecord([], piece, false), false);
  assert.equal(Bout.waitsForRecord([fp.cut], piece, true), false);
  assert.equal(Bout.waitsForRecord([fp.cut], CLONE, false), false, "a body is never a piece");
  Bout.keepEarly(h, piece, [{ part: 1 }]);
  Bout.keepEarly(h, piece, [{ part: 2 }]);
  assert.deepEqual(h.early.get(piece), [{ part: 1 }, { part: 2 }]);
  // nothing kept for another piece
  assert.equal(Bout.routeEarly(h, [fp.cut, fc.cut], piece + 1, CLONE), null);
  // dropped on close, R or a snapshot
  Bout.dropEarly(h);
  assert.equal(Bout.routeEarly(h, [fp.cut, fc.cut], piece, CLONE), null);
});

test("then_go_to_the_cut_striking_its_origin", () => {
  const [fp, fc] = twoCuts(), h = Bout.held(), piece = Pieces.FIRST_LOOSE + 7;
  // the player's limb (origin PLAYER) cut off by the clone: the clone's cut,
  // though the player's comes first
  Bout.keepEarly(h, piece, [{ part: 5 }]);
  const r = Bout.routeEarly(h, [fp.cut, fc.cut], piece, PLAYER);
  assert.equal(r.cut, fc.cut);
  assert.deepEqual(r.changes, [{ part: 5 }]);
  // given back once
  assert.equal(Bout.routeEarly(h, [fp.cut, fc.cut], piece, PLAYER), null);
  // and the clone's limb to the player's cut
  Bout.keepEarly(h, piece, [{ part: 6 }]);
  assert.equal(Bout.routeEarly(h, [fc.cut, fp.cut], piece, CLONE).cut, fp.cut);
});

test("or_apply_at_once_when_no_cut_strikes_it", () => {
  const [fp, fc] = twoCuts(), h = Bout.held(), piece = Pieces.FIRST_LOOSE + 7;
  Bout.keepEarly(h, piece, [{ part: 5 }]);
  // only the player's cut runs now (the clone's ended before the record came)
  const r = Bout.routeEarly(h, [fp.cut], piece, PLAYER);
  assert.equal(r.cut, null);
  assert.deepEqual(r.changes, [{ part: 5 }]);
  // nor a piece already moving that no cut named
  Bout.keepEarly(h, piece, [{ part: 6 }]);
  assert.equal(Bout.routeEarly(h, [fp.cut, fc.cut], piece, null).cut, null);
});

test("later_changes_of_a_waiting_piece_join_the_kept_ones", () => {
  const h = Bout.held(), piece = Pieces.FIRST_LOOSE + 7;
  // kept while a cut ran; that cut is over and the record has not come
  Bout.keepEarly(h, piece, [{ part: 1, removed: false }]);
  assert.equal(Bout.waitsForRecord([], piece, false, h), true, "kept behind the older ones, not applied first");
  Bout.keepEarly(h, piece, [{ part: 1, removed: true }]);
  // the record comes with no cut running: all of them, in the order they came
  assert.deepEqual(Bout.routeEarly(h, [], piece, PLAYER).changes, [{ part: 1, removed: false }, { part: 1, removed: true }]);
  // nothing kept now: applied at once again
  assert.equal(Bout.waitsForRecord([], piece, false, h), false);
  // another piece's kept changes do not hold this one's
  Bout.keepEarly(h, piece + 1, [{ part: 2 }]);
  assert.equal(Bout.waitsForRecord([], piece, false, h), false);
});

test("a_freed_piece_forgets_its_kept_changes", () => {
  const h = Bout.held(), piece = Pieces.FIRST_LOOSE + 7;
  Bout.keepEarly(h, piece, [{ part: 1 }]);
  Bout.keepEarly(h, piece + 1, [{ part: 2 }]);
  Bout.forgetEarly(h, piece);
  assert.equal(h.early.has(piece), false);
  assert.deepEqual(h.early.get(piece + 1), [{ part: 2 }], "only its own");
});

test("a_held_whole_arena_frame_waits_at_most_a_second", () => {
  const h = Bout.held(), wounds = [{ body: 1 }], later = [{ body: 2 }], breaks = [{ body: 2 }];
  Bout.holdWhole(h, "wounds", wounds, 1000);
  assert.equal(Bout.staleWhole(h, 1000 + Bout.WHOLE_WAIT_MS - 1), null);
  // a later frame replaces it, its wait counted from the first
  Bout.holdWhole(h, "wounds", later, 1500);
  Bout.holdWhole(h, "breaks", breaks, 1600);
  assert.deepEqual(Bout.staleWhole(h, 2000), { wounds: later, breaks });
  assert.equal(h.wounds, null);
  assert.equal(h.breaks, null);
  assert.equal(Bout.staleWhole(h, 5000), null);
  // a cut's end shows them sooner, and the wait starts again after
  Bout.holdWhole(h, "breaks", breaks, 6000);
  const [fp] = twoCuts();
  assert.equal(Bout.release(h, [], fp.cut).breaks, breaks);
  Bout.holdWhole(h, "wounds", wounds, 9000);
  assert.equal(Bout.staleWhole(h, 9500), null);
  assert.equal(Bout.staleWhole(h, 10000).wounds, wounds);
});

test("a_snapshot_clears_only_its_own_body", () => {
  const [fp, fc] = twoCuts(), h = Bout.held(), wounds = [{ body: 1 }];
  Bout.keepCaps(h, CLONE, { caps: 1 });
  Bout.keepCaps(h, PLAYER, { caps: 2 });
  h.eyes = new Map([[CLONE, null], [PLAYER, null]]);
  Bout.holdWhole(h, "wounds", wounds, 0);
  // the clone made anew while the clone's cut on the player runs: the
  // player's things and the wounds keep waiting
  const a = Bout.clearBody(h, [fp.cut, fc.cut], CLONE);
  assert.deepEqual([...a.still], [PLAYER]);
  assert.equal(a.wounds, null);
  assert.equal(Bout.takeCaps(h, CLONE), undefined);
  assert.deepEqual(h.caps.get(PLAYER), { caps: 2 });
  assert.deepEqual([...h.eyes.keys()], [PLAYER]);
  assert.equal(h.wounds, wounds);
  // the player's too: nothing still struck, the wounds come
  const b = Bout.clearBody(h, [fp.cut, fc.cut], PLAYER);
  assert.deepEqual([...b.still], [CLONE]);
  assert.equal(b.wounds, null, "the player's cut on the clone still runs");
  const c = Bout.clearBody(h, [fp.cut], CLONE);
  assert.equal(c.still.size, 0);
  assert.equal(c.wounds, wounds);
  assert.equal(h.caps.size, 0);
  assert.equal(h.eyes.size, 0);
});

// (fix-ups 4.6, the owner in play: a new clone drawn with the dead one's
// damage while a charge is held, whole again on letting go.) A swing's cut
// is made at its press, before anything is sent, and holds what changes the
// body it fights until its blade passes: a charge held across a respawn
// held the new clone's voxels (the server sends them as changes) until it
// was let go. The new clone is another body: the cuts begun before it hold
// nothing of it, and what they held of it is shown now.
test("a_charge_held_over_a_spawn_holds_nothing_of_the_new_clone", () => {
  const [fp, fc] = twoCuts();
  // the player's charge, pressed before the spawn: nothing sent yet
  fp.cut.targets = new Set();
  fp.cut.pending = false;
  const piece = Pieces.FIRST_LOOSE + 4; // (the corpse, from the clone)
  const held = [{ part: 1, x: 0, y: 0, z: 0, body: CLONE }, { part: 2, x: 1, y: 0, z: 0, body: CLONE }];
  Cut.hold(fp.cut.q, held);
  Cut.hold(fp.cut.q, [{ part: 0, x: 0, y: 0, z: 0, body: piece }]);
  Cut.free(fp.cut.q, [piece]);
  Cut.hold(fc.cut.q, [{ part: 3, x: 0, y: 0, z: 0, body: PLAYER }]);
  assert.equal(Bout.holderOf([fp.cut, fc.cut], CLONE), fp.cut, "the bug: the charge holds the clone");
  const out = Bout.remade([fp.cut, fc.cut], CLONE);
  // what the charge held is shown now, in the order it came
  assert.deepEqual(out.changes.map((c) => [c.body, c.part]), [[CLONE, 1], [CLONE, 2], [piece, 0]]);
  assert.deepEqual(out.freed, [piece]);
  assert.equal(fp.cut.q.held.length, 0);
  // and the new clone's changes from now are not held
  assert.equal(Bout.holderOf([fp.cut, fc.cut], CLONE), null);
  assert.equal(Bout.holding(Bout.held(), [fp.cut, fc.cut], piece + 1, CLONE), false);
  assert.deepEqual([...Bout.heldBodies([fp.cut, fc.cut])], [PLAYER]);
  // the clone's own cut on the player keeps what it holds
  assert.equal(fc.cut.q.held.length, 1);
  assert.equal(Bout.holderOf([fp.cut, fc.cut], PLAYER), fc.cut);
  // the player's next swing fights the new clone as before
  assert.equal(fp.other, CLONE);
  // a sent strike that named the clone lets go of it too
  const [gp] = twoCuts();
  Cut.hold(gp.cut.q, held);
  assert.equal(Bout.remade([gp.cut], CLONE).changes.length, 2);
  assert.equal(Bout.holderOf([gp.cut], CLONE), null);
});

// --- the clone swings (task 4) ---

load(["hands.js"]);
const { Rig, Motion, Attack, Overhead, Voxels, Net, Weapons, Clone, Hands } = window;
import { ARMS } from "../tools/record-strike-lines.mjs";

const POSES = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const SKIN = Rig.skin(rig, VOXEL_MM);
const CHARGING = { chargeMs: 900, quicken: 0.25 };
const boneAt = (bones, id) => {
  const b = rig.parts.findIndex((p) => p.id === id);
  return [bones[16 * b + 12], bones[16 * b + 13], bones[16 * b + 14]];
};
// A body as a fresh arena spawns it (fixtures/clone.bin: the player's is
// the same), its rigid for body `id`, placed with `bones` as main.js's
// placeBody does.
function bodyOf(id, bones) {
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  const v = { id, rigid: Cut.rigid(set, SKIN, VOXEL_MM / 1000), placed: false, centre: [0, 0, 0], radius: 0, top: 0 };
  const w = Cut.place(v.rigid, bones), half = VOXEL_MM / 2000;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.rigid.count; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[3 * i + k]); hi[k] = Math.max(hi[k], w[3 * i + k]); }
  v.centre = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  v.radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + half * Math.sqrt(3);
  v.top = hi[1] + half;
  v.placed = true;
  return v;
}
// Core.fly indexes the cells of a posed body. Compare every step up to
// impact with the ordinary, unindexed firstTouch on the very same bodies.
test("rounds_keep_the_first_touch_through_close_misses_ties_and_reposing", () => {
  const { Core, Bow } = window;
  assert.ok(Core.ready);
  const row = { length_mm: 28, zones: [{ from_mm: 0, to_mm: 28, contact: "piercing", half_thickness_mm: 4, pointed: true }] };
  const rifle = Cut.reach(row, VOXEL_MM, true);
  const pose = (x, yaw) => Rig.matrices(rig, { pos: [x, 0, 4], yaw }, Rig.zero(rig));
  const a = bodyOf(PLAYER, pose(0, 0)), b = bodyOf(CLONE, pose(0, 0));
  function shoot(bodies, x, reach, wet = null) {
    const len = 0.015, wind = [7, 0, -3];
    const segs = Bow.flyTouching({ p: [x, 1.12, 0], v: [0, 0, 400] }, 1 / 60, 0.004, wet, 0.7, wind, len, bodies, reach);
    let first;
    for (const { from, to, hit } of segs) {
      if (first) { assert.equal(hit, undefined); continue; }
      const prev = Bow.blade(from.p, from.v, len), next = Bow.blade(to.p, to.v, len);
      for (const body of bodies) {
        const u = Cut.firstTouchAny(prev, next, [body], reach);
        if (u >= 0 && (!first || u < first.u)) first = { u, body };
      }
      if (!first) assert.equal(hit, null);
      else {
        assert.equal(hit.u, first.u);
        assert.equal(hit.v.id, first.body.id);
      }
    }
    return first?.body.id;
  }
  assert.equal(shoot([a, b], 0, rifle), PLAYER);
  assert.equal(shoot([b, a], 0, rifle), CLONE);
  assert.equal(shoot([a], 0.5, rifle), undefined);
  assert.equal(shoot([a], 0, 0.019, p => p[2] > 3.8), PLAYER);
  // Move the same handle within a deliberately loose outer sphere.
  Cut.place(a.rigid, pose(0.5, 0.7));
  a.radius += 0.5;
  assert.equal(shoot([a, b], 0, rifle), CLONE);
  assert.equal(shoot([a], 0.5, rifle), PLAYER);
});

const standingPose = (root) => ({ ...root, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] });
// holds of body `body` holding `weapon` in `hands`
function holdsOf(body, weapon, hands) {
  const h = new Map();
  for (const hand of hands) h.set(`${body}:${hand === "right" ? 1 : 0}`, { item: 9, weapon });
  return h;
}
// The player standing `dist` m in front of the clone (at Clone.HOME, yaw 0,
// facing −z), facing it, holding nothing: its target and placed body.
function playerAhead(dist) {
  const root = { pos: [0, 0, Clone.HOME[2] - dist], yaw: Math.PI, pitch: 0, roll: 0, lift: 0 };
  const angles = Rig.clamp(rig, Motion.angles(rig, standingPose(root), Rig.zero(rig)));
  const bones = Rig.matrices(rig, root, angles);
  const body = bodyOf(PLAYER, bones);
  const chest = (boneAt(bones, "torso")[1] + boneAt(bones, "neck")[1]) / 2;
  return { root, angles, bones, body, chest, target: () => Clone.target(null, angles, root, PLAYER) };
}
// The clone's fighter swinging `weapon` (null: nothing) of `kind` in
// `hands` at the player, aimed at its chest, let go at once (a click):
// { f, holds, held, swing, pose(now) (its angles posed then, Clone.finish
// with the swing, as main.js poses it), env }.
function cloneSwinging(weapon, kind, hands, dist, now = 1000, arms = ARMS) {
  const p = playerAhead(dist), holds = weapon ? holdsOf(CLONE, weapon, hands) : new Map();
  const root = { pos: Clone.HOME.slice(), yaw: 0, pitch: 0, roll: 0, lift: 0 };
  const f = Bout.fighter(CLONE, PLAYER);
  const held = Weapons.swingFor(arms, holds, CLONE, kind);
  const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(held.row, held.grip), kind);
  const swing = Bout.begin(f, held, kind, variant, now, CHARGING, { height: Bout.aimHeight(true, p.chest, p.body.top, 0), feet: 0 }, rig);
  Bout.input({ kind, holdUntil: now }, now); // (marks nothing here: the click's release follows)
  Attack.release(swing, now + 1);
  f.swing = swing;
  f.root = root;
  const s = standingPose(root);
  const pose = (t) => {
    const a = Motion.angles(rig, s, Rig.zero(rig));
    const both = held.grip === 2;
    return Clone.finish(rig, s, a, holds, null, t, held.bare ? null : held.row, both, held.grip, swing);
  };
  const others = [p.body, bodyOf(CLONE, Rig.matrices(rig, root, pose(now)))];
  const env = {
    rig, bodies: Bout.placed(others, f, () => undefined), target: (v) => (v.id === PLAYER ? p.target() : v.id === CLONE ? Clone.target(null, Rig.zero(rig), root) : null),
    voxelMm: VOXEL_MM, thrustCos: Cut.THRUST_COS, pathSamples: PATH_SAMPLES,
  };
  return { f, holds, held, swing, pose, env, p };
}
// The first strike line over the active stage (u in tenths), or null.
function firstLine(c) {
  const start = c.swing.t0 + c.swing.windup + (c.swing.holdMs || 0);
  for (let k = 0; k <= 10; k++) {
    const u = k / 10, now = start + u * c.swing.active;
    c.f.angles = c.pose(now);
    const out = Bout.strikeLine(c.f, c.env, now, c.swing.row, u, k === 0);
    if (out) return out;
  }
  return null;
}

// Whether the swing touches anything it may strike as the game's contact
// test judges it (main.js's cutFrame: Bout.firstTouch frame by frame over
// the active stage, its blade where the posed arm holds it, then the last
// stretch to u 1 with Bout.lastTouch), with frames `frameMs` apart, the
// first `offset` ms into the active stage: the u it touches at, or −1.
function frameContact(c, offset = 0, frameMs = 1000 / 60) {
  const swing = c.swing, row = swing.row, start = c.swing.t0 + c.swing.windup + (c.swing.holdMs || 0);
  const reach = Cut.reach(row, VOXEL_MM, Attack.drivesIn(swing, row));
  let prev = null, prevU = 0;
  for (let t = start + offset; ; t += frameMs) {
    const ph = Attack.phase(swing, t), angles = c.pose(t);
    if (ph.stage !== "active") {
      if (!prev) return -1;
      const end = Attack.path(rig, c.f.root, angles, row, swing, 1, 1)[0];
      return Bout.lastTouch(prev, prevU, end, c.env.bodies, reach);
    }
    const blade = Attack.blade(rig, Rig.matrices(rig, c.f.root, angles), row, swing.hand);
    const g = Bout.firstTouch(prev, blade, c.env.bodies, reach);
    if (g >= 0) return prev ? prevU + (ph.u - prevU) * g : ph.u;
    prev = blade;
    prevU = ph.u;
  }
}

test("the_clones_strike_line_names_it_and_targets_the_player", () => {
  const c = cloneSwinging("broadsword", "light", ["right"], 1.2);
  // the clone's own body is in the arena, but never a body it may strike
  assert.deepEqual(c.env.bodies.map((v) => v.id), [PLAYER]);
  const out = firstLine(c);
  assert.ok(out);
  assert.match(out.line, /^strike 2 broadsword light /);
  assert.deepEqual(out.targets.map((t) => t.body), [PLAYER]);
  // out of reach, none
  assert.equal(firstLine(cloneSwinging("broadsword", "light", ["right"], 3.5)), null);
});

for (const [name, weapon, kind, hands, dist] of [
  ["a_clone_swing_at_chest_height_reaches_a_standing_player", "broadsword", "light", ["right"], 1.2],
  ["a_clone_spear_in_two_hands_reaches_a_standing_player", "spear", "light", ["right", "left"], 1.8],
  ["a_clone_dagger_reaches_a_standing_player", "dagger", "light", ["right"], 0.9],
  ["a_clone_bare_fist_reaches_a_standing_player", null, "light", [], 0.8],
]) {
  test(name, () => {
    const c = cloneSwinging(weapon, kind, hands, dist);
    if (weapon === "spear") assert.equal(c.held.grip, 2);
    if (!weapon) assert.equal(c.held.weapon, Weapons.BARE);
    const out = firstLine(c);
    assert.ok(out, `${weapon || "fist"} at ${dist} m reaches nothing`);
    assert.deepEqual(out.targets.map((t) => t.body), [PLAYER]);
  });
}

test("the_aim_is_the_chest_standing_and_the_top_when_down", () => {
  const p = playerAhead(1.2);
  // (the middle of the chest, about the overhead view's CHEST height)
  const h = Bout.aimHeight(true, p.chest, p.body.top, 0);
  assert.ok(h > 1.1 && h < 1.4, `chest at ${h.toFixed(2)} m`);
  assert.equal(Bout.aimHeight(false, p.chest, 0.4, 0.1), 0.4 - 0.1);
  // aimed there, the swing's pitch is overhead's for that height
  const f = Bout.fighter(CLONE, PLAYER), held = Weapons.swingFor(ARMS, holdsOf(CLONE, "broadsword", ["right"]), CLONE, "light");
  const s = Bout.begin(f, held, "light", "slash", 0, CHARGING, { height: h, feet: 0.2 }, rig);
  assert.ok(Math.abs(s.aim.pitch - Attack.aimPitch(s, held.row, h, rig)) < 1e-12);
  // the player's view passes through unchanged
  const view = { over: false, pitch: 0.17, hover: null, feet: 0 };
  assert.equal(Bout.begin(f, held, "light", "slash", 0, CHARGING, view, rig).aim.pitch, 0.17);
  // nothing begins crumpled, or with a hand that does not grasp
  assert.equal(Bout.begin({ ...f, crumpled: true }, held, "light", "slash", 0, CHARGING, view, rig), null);
  assert.equal(Bout.begin({ ...f, grasp: { left: true, right: false } }, held, "light", "slash", 0, CHARGING, view, rig), null);
  assert.equal(Bout.begin(f, null, "light", "slash", 0, CHARGING, view, rig), null);
});

test("synthetic_input_releases_a_charge_at_hold_until", () => {
  const f = Bout.fighter(CLONE, PLAYER), held = Weapons.swingFor(ARMS, holdsOf(CLONE, "broadsword", ["right"]), CLONE, "heavy");
  const t0 = 1000, holdUntil = t0 + held.def.windup_ms + 450;
  const order = { kind: "heavy", holdUntil, height: 1.25 };
  const begin = (kind) => Bout.begin(f, held, kind, "slash", t0, CHARGING, { height: order.height, feet: 0 }, rig);
  let now = { swing: null, early: null };
  // pressed once only
  const first = Bout.input(order, t0);
  assert.equal(first.pressed, "heavy");
  assert.equal(first.cancel, false);
  assert.equal(first.pitch, undefined);
  let out = Attack.step(now, first, t0, begin);
  assert.ok(out.begun && out.swing.held);
  for (let t = t0 + 16; t < holdUntil; t += 16) {
    const inp = Bout.input(order, t);
    assert.equal(inp.pressed, null);
    out = Attack.step({ swing: out.swing, early: out.early }, inp, t, begin);
    assert.ok(out.swing.held, `held at ${t}`);
  }
  out = Attack.step({ swing: out.swing, early: out.early }, Bout.input(order, holdUntil), holdUntil, begin);
  assert.equal(out.swing.held, false);
  assert.equal(out.swing.holdMs, 450);
  assert.equal(out.swing.charge, 0.5);
  // its aim is the one it began with (no pitch to follow)
  assert.ok(Math.abs(out.swing.aim.pitch - Attack.aimPitch(out.swing, held.row, 1.25, rig)) < 1e-12);
  // a light order is a click: let go on the frame it is pressed
  const light = { kind: "light", holdUntil: t0, height: 1.25 }, lh = Weapons.swingFor(ARMS, holdsOf(CLONE, "broadsword", ["right"]), CLONE, "light");
  const o2 = Attack.step({ swing: null, early: null }, Bout.input(light, t0), t0, (k) => Bout.begin(f, lh, k, "slash", t0, CHARGING, { height: 1.25, feet: 0 }, rig));
  assert.equal(o2.swing.held, false);
  assert.equal(o2.swing.holdMs, 0);
  // no order: nothing pressed, nothing down
  const none = Bout.input(null, t0);
  assert.equal(none.pressed, null);
  assert.equal(none.down("light"), false);
});

test("the_clone_loses_its_swing_with_its_hand", () => {
  // its sword hand stops grasping mid-windup, before anything was sent:
  // its running swing is lost (main.js's loseSwing drops it and its cut)
  const c = cloneSwinging("broadsword", "light", ["right"], 1.2);
  const mid = c.swing.t0 + c.swing.windup / 2, held = () => Weapons.swingFor(ARMS, c.holds, CLONE, c.swing.kind);
  assert.equal(Bout.losesSwing(c.f, held(), false, mid), false, "both hands grasp: it goes on");
  c.f.grasp = { left: true, right: false };
  assert.equal(Bout.losesSwing(c.f, held(), false, mid), true);
  // its strike already sent, it finishes (its reply is awaited in order)
  assert.equal(Bout.losesSwing(c.f, held(), true, mid), false);
  // the sword let go (nothing held now): lost too
  c.f.grasp = { left: true, right: true };
  assert.equal(Bout.losesSwing(c.f, null, false, mid), true);
  // a punch goes on only while its own fist grasps
  const p = cloneSwinging(null, "light", [], 0.8), pmid = p.swing.t0 + p.swing.windup / 2;
  const fist = Weapons.swingFor(ARMS, new Map(), CLONE, "light");
  assert.equal(Bout.losesSwing(p.f, fist, false, pmid), false);
  p.f.grasp = { left: true, right: false };
  assert.equal(Bout.losesSwing(p.f, fist, false, pmid), p.swing.hand === "right");
  // no swing, nothing lost; and a swing it cannot begin is none
  assert.equal(Bout.losesSwing(Bout.fighter(CLONE, PLAYER), held(), false, mid), false);
  assert.equal(Bout.begin({ ...c.f, grasp: { left: true, right: false } }, c.held, "light", c.swing.variant, mid, CHARGING, { height: 1.2, feet: 0 }, rig), null);
});

// 3D-3 Task 1: a swing ends when the server has emptied its hand, though
// the drop still waits for a cut's reveal to be shown. main.js's loseSwing
// asks Bout.swingLost, given both what is shown (the gate's `shown`, the
// fighter's own grasp) and what was heard (the gate's `waiting`, the caps
// kept for the reveal): each test below has a case the shown state gets
// wrong.
const STAGES = ["windup", "hold", "active", "recover"];
// body 1 holding the dagger in its left hand and the sword in its right
const daggerAndSword = () => new Map([["1:0", { item: 7, weapon: "dagger" }], ["1:1", { item: 8, weapon: "broadsword" }]]);
// `holds` without the rows `keys`
const without = (holds, ...keys) => {
  const m = new Map(holds);
  for (const k of keys) m.delete(k);
  return m;
};
// A holds gate showing `shown` while `heard` waits behind a cut's reveal
// that strikes `body` (Clone.holdsArrive, as main.js feeds it).
function gateOf(shown, heard, body) {
  const g = Clone.holdsGate(shown);
  Clone.holdsArrive(g, heard, true, new Set([body]));
  return g;
}
// A Bout.held record keeping caps `caps` for `body` (none: undefined).
function keptOf(body, caps) {
  const h = Bout.held();
  if (caps !== undefined) Bout.keepCaps(h, body, { caps });
  return h;
}
// Body `body`'s fighter (both hands grasping) swinging `kind` with what
// `holds` gives it (in `hand`, or Weapons.swingFor's own choice when
// none), held 200 ms past its windup and then let go: { f, swing, at }
// with `at[stage]` a moment inside each of STAGES.
function fighterSwinging(body, holds, kind, hand, arms = ARMS, now = 1000) {
  const f = Bout.fighter(body, body === PLAYER ? CLONE : PLAYER);
  const held = hand ? Weapons.swingFor(arms, holds, body, kind, hand) : Weapons.swingFor(arms, holds, body, kind);
  const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(held.row, held.grip), kind);
  const swing = Bout.begin(f, held, kind, variant, now, CHARGING, { height: 1.2, feet: 0 }, rig);
  assert.ok(swing, "the swing begins");
  Attack.release(swing, now + swing.windup + 200);
  f.swing = swing;
  const first = {};
  for (let t = now; t < now + 10000; t++) {
    const st = Attack.phase(swing, t).stage;
    if (!(st in first)) first[st] = t;
    if (st === "done") break;
  }
  const at = {};
  for (const st of STAGES) {
    assert.ok(st in first, `${st} reached`);
    at[st] = first[st] + 1;
    assert.equal(Attack.phase(swing, at[st]).stage, st);
  }
  return { f, swing, held, at };
}
const lost = (f, g, kept, sent, t, arms = ARMS) => Bout.swingLost(f, arms, g, kept, sent, t);

test("heard_holds_are_the_servers_last_word", () => {
  const g = Clone.holdsGate(daggerAndSword());
  assert.equal(Bout.heardHolds(g), g.shown, "nothing waiting: the shown map");
  const next = without(daggerAndSword(), "1:0");
  Clone.holdsArrive(g, next, true, new Set([1]));
  assert.equal(g.shown.has("1:0"), true, "still drawn until the reveal");
  assert.equal(Bout.heardHolds(g).has("1:0"), false, "but the server has emptied it");
  assert.equal(Bout.heardHolds(g), g.waiting);
  Clone.holdsReveal(g);
  assert.equal(Bout.heardHolds(g), g.shown);
});

test("heard_grasp_reads_the_kept_caps", () => {
  const h = keptOf(1, 0b111110);
  assert.deepEqual(Bout.heardGrasp(h, 1, { left: true, right: true }), { left: false, right: true });
  const given = { left: true, right: true };
  assert.equal(Bout.heardGrasp(h, 2, given), given, "nothing kept: the grasp given");
  // reading does not take the kept line (it waits for its reveal)
  assert.ok(Bout.takeCaps(h, 1));
});

test("a_stab_in_flight_ends_when_the_server_has_emptied_its_hand", () => {
  const { f, at } = fighterSwinging(PLAYER, daggerAndSword(), "light", "left");
  assert.equal(f.swing.hand, "left");
  const full = daggerAndSword(), emptied = without(full, "1:0"), none = keptOf(1);
  const heardEmpty = gateOf(full, emptied, PLAYER); // shown holding, heard empty
  const shownEmpty = { shown: emptied, waiting: full }; // the other way round
  for (const st of STAGES) {
    const t = at[st];
    assert.equal(lost(f, heardEmpty, none, false, t), true, `lost at ${st}`);
    assert.equal(lost(f, shownEmpty, none, false, t), false, `judged by what is heard, not shown, at ${st}`);
    assert.equal(lost(f, heardEmpty, none, true, t), false, `a sent strike finishes at ${st}`);
    assert.equal(lost(f, Clone.holdsGate(full), none, false, t), false, `nothing changed at ${st}`);
  }
});

test("a_swing_ends_when_the_server_says_its_hand_cannot_grasp", () => {
  const { f, at } = fighterSwinging(PLAYER, daggerAndSword(), "light", "left");
  const g = Clone.holdsGate(daggerAndSword());
  for (const st of STAGES) {
    const t = at[st];
    f.grasp = { left: true, right: true };
    assert.equal(lost(f, g, keptOf(1, 0b111111), false, t), false, `both grasp at ${st}`);
    assert.equal(lost(f, g, keptOf(1, 0b111110), false, t), true, `the left cannot grasp at ${st}`);
    assert.equal(lost(f, g, keptOf(1, 0b111101), false, t), false, `the other hand's grasp is not this swing's at ${st}`);
    // judged by the heard caps, not the fighter's shown grasp
    f.grasp = { left: false, right: true };
    assert.equal(lost(f, g, keptOf(1, 0b111111), false, t), false, `the heard caps say it grasps at ${st}`);
    assert.equal(lost(f, g, keptOf(1), false, t), true, `nothing kept: the fighter's grasp at ${st}`);
  }
});

test("the_clones_swing_is_lost_by_the_same_rule", () => {
  const full = holdsOf(CLONE, "broadsword", ["right"]), emptied = without(full, `${CLONE}:1`);
  const { f, at } = fighterSwinging(CLONE, full, "light");
  assert.equal(f.swing.hand, "right");
  for (const st of STAGES) {
    const t = at[st];
    assert.equal(lost(f, gateOf(full, emptied, CLONE), keptOf(CLONE), false, t), true, `its sword let go, at ${st}`);
    assert.equal(lost(f, { shown: emptied, waiting: full }, keptOf(CLONE), false, t), false, `heard, not shown, at ${st}`);
    assert.equal(lost(f, Clone.holdsGate(full), keptOf(CLONE, 0b111101), false, t), true, `its right cannot grasp, at ${st}`);
    assert.equal(lost(f, Clone.holdsGate(full), keptOf(PLAYER, 0b111100), false, t), false, `the player's caps are not its, at ${st}`);
  }
});

// the arms with the gloves (a soft zone: worn), as the_players_fist_pose_is_unchanged has them
const GLOVED = (() => {
  const gloves = {
    contact: "blunt", grip_mm: 0, length_mm: 110, blade_mm: 110, hands: 2, half_thickness_mm: 42, contact_area: 300,
    zones: [{ from_mm: 0, to_mm: 110, contact: "blunt", half_thickness_mm: 42, contact_area: 300, soft: true }],
  };
  return { weapons: { ...ARMS.weapons, gloves }, attacks: { ...ARMS.attacks, "gloves/light": ARMS.attacks["fist/light"], "gloves/heavy": ARMS.attacks["fist/heavy"] } };
})();

test("a_gloved_punch_is_lost_when_the_gloves_come_off_or_its_fist_lets_go", () => {
  const worn = holdsOf(PLAYER, "gloves", ["right", "left"]), off = new Map();
  for (const kind of ["light", "heavy"]) {
    const { f, at } = fighterSwinging(PLAYER, worn, kind, null, GLOVED);
    assert.equal(f.swing.weapon, "gloves");
    const own = f.swing.hand === "left" ? 0b111110 : 0b111101, other = f.swing.hand === "left" ? 0b111101 : 0b111110;
    for (const st of STAGES) {
      const t = at[st];
      assert.equal(lost(f, Clone.holdsGate(worn), keptOf(PLAYER), false, t, GLOVED), false, `worn, at ${kind} ${st}`);
      assert.equal(lost(f, gateOf(worn, off, PLAYER), keptOf(PLAYER), false, t, GLOVED), true, `taken off, at ${kind} ${st}`);
      assert.equal(lost(f, { shown: off, waiting: worn }, keptOf(PLAYER), false, t, GLOVED), false, `heard, not shown, at ${kind} ${st}`);
      assert.equal(lost(f, Clone.holdsGate(worn), keptOf(PLAYER, own), false, t, GLOVED), true, `its own fist cannot grasp, at ${kind} ${st}`);
      assert.equal(lost(f, Clone.holdsGate(worn), keptOf(PLAYER, other), false, t, GLOVED), false, `the other fist's grasp, at ${kind} ${st}`);
    }
  }
});

test("a_two_handed_spear_with_one_hand_emptied_is_lost", () => {
  // the server keeps it in the hand that still grasps, one-handed, and
  // clears the other's grasp (strike.rs's hand fates): both are heard
  // before the cut's reveal shows them
  const both = holdsOf(PLAYER, "spear", ["right", "left"]);
  const { f, at } = fighterSwinging(PLAYER, both, "light", null);
  assert.equal(f.swing.grip, 2);
  const kept = holdsOf(PLAYER, "spear", ["right"]);
  for (const st of STAGES) {
    const t = at[st];
    assert.equal(lost(f, Clone.holdsGate(both), keptOf(PLAYER), false, t), false, `in both hands, at ${st}`);
    assert.equal(lost(f, gateOf(both, kept, PLAYER), keptOf(PLAYER, 0b111110), false, t), true, `its left let go, at ${st}`);
    assert.equal(lost(f, Clone.holdsGate(both), keptOf(PLAYER, 0b111110), false, t), true, `its left cannot grasp, at ${st}`);
    assert.equal(lost(f, gateOf(both, new Map(), PLAYER), keptOf(PLAYER), false, t), true, `dropped, at ${st}`);
  }
});

test("guard_a_put_down_or_a_swap_with_no_cut_running_ends_the_swing", () => {
  // (a guard, not a discriminating test: with no cut running the frame is
  // shown at once, so the heard holds and the shown are the same map)
  const { f, at } = fighterSwinging(PLAYER, daggerAndSword(), "light", "left");
  const emptied = without(daggerAndSword(), "1:0");
  const swapped = daggerAndSword();
  swapped.set("1:0", { item: 9, weapon: "mace" });
  for (const next of [emptied, swapped]) {
    const g = Clone.holdsGate(daggerAndSword());
    Clone.holdsArrive(g, next, false);
    assert.equal(Bout.heardHolds(g), g.shown);
    for (const st of STAGES) assert.equal(lost(f, g, keptOf(PLAYER), false, at[st]), true, st);
  }
});

// main.js's player's arm posing before it was lifted into Hands.poseFists
// (2235-2239 at 9addad2), kept here as the reference it must match.
function playerArmsBefore(angles, swing, now, carried, bareKept, works, isCrumpled) {
  const held = carried && carried.held, row = carried && carried.row;
  const bare = !!swing && swing.weapon === Weapons.BARE && !isCrumpled;
  const fists = !isCrumpled && (swing ? swing.style === "fists" : !!row && Weapons.style(row) === "fists");
  if (fists) Hands.keep(angles, bareKept);
  if (!isCrumpled && (swing || row)) Attack.apply(rig, angles, swing, now, row, held ? held.hand : undefined, carried ? carried.grip : undefined);
  if (bare) Hands.ease(angles, bareKept, Hands.bareWeight(Attack.phase(swing, now)));
  if (fists) Hands.hang(angles, bareKept, works);
  return angles;
}

test("the_players_fist_pose_is_unchanged", () => {
  const GLOVES = {
    contact: "blunt", grip_mm: 0, length_mm: 110, blade_mm: 110, hands: 2, half_thickness_mm: 42, contact_area: 300,
    zones: [{ from_mm: 0, to_mm: 110, contact: "blunt", half_thickness_mm: 42, contact_area: 300, soft: true }],
  };
  const arms = { weapons: { ...ARMS.weapons, gloves: GLOVES }, attacks: { ...ARMS.attacks, "gloves/light": ARMS.attacks["fist/light"], "gloves/heavy": ARMS.attacks["fist/heavy"] } };
  const root = { pos: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, lift: 0 };
  const cases = [];
  for (const kind of ["light", "heavy"]) {
    for (const [weapon, hands] of [[null, []], ["gloves", ["right", "left"]], ["broadsword", ["right"]]]) {
      const holds = weapon ? holdsOf(PLAYER, weapon, hands) : new Map();
      const held = Weapons.swingFor(arms, holds, PLAYER, kind);
      const carried = weapon ? { held: Weapons.held(holds, PLAYER), row: held.row, grip: held.grip, hand: held.hand } : null;
      const swing = Overhead.beginSwing(held, kind, Attack.variant({ fwd: 0, side: 0, ground: true, boost: 1e6 }, Attack.style(held.row, held.grip), kind), 0, CHARGING, { over: false, pitch: 0.1, hover: null, feet: 0 }, rig, { left: true, right: true });
      Attack.release(swing, kind === "heavy" ? swing.windup + 300 : 1);
      const end = swing.windup + swing.holdMs + swing.active + swing.recover + 50;
      for (let t = 0; t <= end; t += 37) {
        for (const works of [[true, true], [false, true], [true, false]]) {
          cases.push({ swing, t, carried, works, crumpled: false });
          cases.push({ swing: null, t, carried, works, crumpled: false });
        }
        cases.push({ swing, t, carried, works: [true, true], crumpled: true });
      }
    }
  }
  const keptA = {}, keptB = {};
  let n = 0;
  for (const c of cases) {
    const s = { ...standingPose(root), t: c.t / 1000 + 1, speed: 0.8, stride: c.t / 500 };
    const a = Motion.angles(rig, s, Rig.zero(rig)), b = Motion.angles(rig, s, Rig.zero(rig));
    playerArmsBefore(a, c.swing, c.t, c.carried, keptA, c.works, c.crumpled);
    const held = c.carried && c.carried.held;
    Hands.poseFists(rig, b, c.swing, c.t, c.carried ? c.carried.row : null, held ? held.hand : undefined, c.carried ? c.carried.grip : undefined, keptB, c.works, c.crumpled);
    for (const k of Object.keys(rig.joints)) assert.deepEqual(Array.from(b[k]), Array.from(a[k]), `${k} #${n}`);
    assert.equal(b.lift, a.lift);
    n++;
  }
  assert.ok(n > 300);
});

// --- the clone fights (task 6) ---

load(["rack.js", "mind.js"]);
const { Mind } = window;

// The arms rows as game/src/arms.rs seeds them (weapons() and ATTACKS): the
// stand-off is the real game's.
const zoneR = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, ...flags,
});
const rowR = (grip_mm, length_mm, hands, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, zones,
});
const atk = (base_momentum, windup_ms, active_ms, recover_ms) => ({ base_momentum, windup_ms, active_ms, recover_ms });
const REAL = {
  weapons: {
    broadsword: rowR(120, 900, 1, [zoneR(0, 900, "edged", 2, 45)]),
    dagger: rowR(100, 280, 1, [zoneR(0, 280, "edged", 2, 25, { pointed: true })]),
    spear: rowR(800, 1600, 2, [zoneR(0, 1300, "blunt", 15, 2000), zoneR(1300, 1600, "piercing", 6, 1900, { pointed: true })]),
    "spear-1h": rowR(1200, 1200, 1, [zoneR(0, 900, "blunt", 15, 2000), zoneR(900, 1200, "piercing", 6, 1900, { pointed: true })]),
    mace: rowR(120, 700, 1, [zoneR(0, 520, "blunt", 12, 1900), zoneR(520, 700, "blunt", 45, 1700)]),
    "morning-star": rowR(120, 850, 1, [zoneR(0, 660, "blunt", 12, 1900), zoneR(660, 850, "blunt", 50, 1850, { spikes: 3 })]),
    gloves: rowR(0, 110, 2, [zoneR(0, 110, "blunt", 42, 300, { soft: true })]),
    fist: rowR(0, 90, 1, [zoneR(0, 90, "blunt", 38, 300, { soft: true })]),
  },
  attacks: {
    "broadsword/light": atk(88, 180, 160, 260), "broadsword/heavy": atk(500, 420, 200, 480),
    "dagger/light": atk(80, 120, 110, 180), "dagger/heavy": atk(220, 280, 140, 320),
    "spear/light": atk(80, 220, 180, 300), "spear/heavy": atk(90, 460, 220, 520),
    "mace/light": atk(140, 260, 180, 340), "mace/heavy": atk(785, 520, 220, 600),
    "morning-star/light": atk(160, 300, 190, 380), "morning-star/heavy": atk(780, 580, 230, 660),
    "gloves/light": atk(100, 100, 120, 160), "gloves/heavy": atk(230, 220, 140, 260),
    "fist/light": atk(60, 100, 120, 160), "fist/heavy": atk(120, 220, 140, 260),
    "broadsword/light-2h": atk(117, 150, 133, 433), "broadsword/heavy-2h": atk(667, 350, 167, 800),
    "mace/light-2h": atk(187, 217, 150, 567), "mace/heavy-2h": atk(1047, 433, 183, 1000),
    "morning-star/light-2h": atk(213, 250, 158, 633), "morning-star/heavy-2h": atk(1040, 483, 192, 1100),
    "spear/light-1h": atk(60, 183, 150, 240), "spear/heavy-1h": atk(68, 383, 183, 416),
  },
};
// The reach of what body CLONE holds (`weapon` in `hands`; null: nothing),
// as Bout.view measures it.
function reachOf(weapon, hands, arms = REAL) {
  const held = Weapons.swingFor(arms, weapon ? holdsOf(CLONE, weapon, hands) : new Map(), CLONE, "light");
  return Bout.reach(held.row, Attack.style(held.row, held.grip), rig, held.grip, held.hand);
}

test("reach_is_measured_from_the_swing", () => {
  const sword = reachOf("broadsword", ["right"]), spear2 = reachOf("spear", ["right", "left"]), spear1 = reachOf("spear", ["right"]);
  const fist = reachOf(null, []), dagger = reachOf("dagger", ["right"]), mace = reachOf("mace", ["right"]), star = reachOf("morning-star", ["right"]);
  assert.ok(sword < spear2, `sword ${sword} spear ${spear2}`);
  assert.ok(spear1 < spear2, `spear one-handed ${spear1} two ${spear2}`);
  for (const [name, r] of [["sword", sword], ["spear1", spear1], ["dagger", dagger], ["mace", mace], ["star", star]]) assert.ok(fist < r, `fist ${fist} ${name} ${r}`);
  // longer than the arm alone, shorter than arm and weapon laid end to end
  assert.ok(sword > 0.9 && sword < 0.9 + 0.8, `${sword}`);
  // the same answer again (cached), and per row: a longer blade reaches further
  assert.equal(reachOf("broadsword", ["right"]), sword);
  const long = { weapons: { ...REAL.weapons, broadsword: rowR(120, 1200, 1, [zoneR(0, 1200, "edged", 2, 45)]) }, attacks: REAL.attacks };
  assert.ok(reachOf("broadsword", ["right"], long) > sword + 0.2);
  // nothing to measure: none
  assert.equal(Bout.reach(null, "blade", rig), 0);
});

// The mind's view of the clone (at `pos`, facing −z) holding `weapon` in
// `hands`, against the player standing at `you` (feet) with `over`.
function viewOf(weapon, hands, pos, you, over = {}) {
  const f = Bout.fighter(CLONE, PLAYER);
  const held = Weapons.swingFor(REAL, weapon ? holdsOf(CLONE, weapon, hands) : new Map(), CLONE, "light");
  const me = { pos, yaw: 0, posture: 0, caps: null, held, radius: Move.BODY_RADIUS };
  const them = { pos: you, posture: 0, caps: null, radius: Move.BODY_RADIUS, chest: 1.3, top: 1.8, ...over };
  return Bout.view(f, true, me, them, over.items || [], rig);
}

test("the_view_reports_a_downed_player", () => {
  const at = [0, 0, Clone.HOME[2] - 1.0];
  const standing = viewOf("broadsword", ["right"], Clone.HOME.slice(), at);
  assert.equal(standing.other.down, false);
  assert.equal(standing.other.alive, true);
  assert.equal(standing.other.awake, true);
  assert.equal(standing.self.armed, true);
  assert.equal(standing.self.swinging, false);
  const m = Mind.create(), knobs = { light: 1, heavy: 0, charged: 0, pauseMin: 0, pauseMax: 0, chargeMs: 900 };
  assert.ok(Math.abs(Mind.decide(m, standing, knobs, 0, () => 0.5).attack.height - 1.3) < 1e-9, "the chest standing");
  // kneeling: down, aimed at its top
  const down = viewOf("broadsword", ["right"], Clone.HOME.slice(), at, { posture: Clone.KNEELING, top: 0.9 });
  assert.equal(down.other.down, true);
  down.self.yaw = Mind.decide(Mind.create(), down, knobs, 0, () => 0.5).face; // (a slash over a downed body: turned, Mind.DOWN_TURN)
  assert.ok(Math.abs(Mind.decide(Mind.create(), down, knobs, 0, () => 0.5).attack.height - 0.45) < 1e-9, "into its body down (Mind.DOWN_AIM)");
  // unconscious: not awake (it stands over them); dead: not alive
  const CONSCIOUS = 1 << 4, ALIVE = 1 << 5;
  assert.equal(viewOf("broadsword", ["right"], Clone.HOME.slice(), at, { caps: ALIVE }).other.awake, false);
  assert.equal(viewOf("broadsword", ["right"], Clone.HOME.slice(), at, { caps: CONSCIOUS }).other.alive, false);
  assert.equal(Mind.decide(Mind.create(), viewOf("broadsword", ["right"], Clone.HOME.slice(), at, { caps: ALIVE }), knobs, 0, () => 0.5).attack, null);
  // unknown heights: the chest's default above its feet
  const unknown = viewOf(null, [], Clone.HOME.slice(), [0, 0.2, 0], { chest: null, top: null });
  assert.ok(Math.abs(unknown.other.chest - (0.2 + Bout.AIM_CHEST)) < 1e-12);
  assert.equal(unknown.other.top, unknown.other.chest);
  assert.equal(unknown.self.armed, false);
  // floor items: a weapon is one, the gloves are not
  const items = viewOf(null, [], Clone.HOME.slice(), at, { items: [{ id: 1001, pos: [0, 0, 3], row: REAL.weapons.mace }, { id: 1002, pos: [0, 0, 3], row: REAL.weapons.gloves }] }).items;
  assert.deepEqual(items.map((it) => [it.id, it.weapon]), [[1001, true], [1002, false]]);
});

test("at_the_stand_off_every_weapons_light_swing_reaches_a_standing_player", () => {
  const knobs = { light: 1, heavy: 0, charged: 0, pauseMin: 0, pauseMax: 0, chargeMs: 900 };
  for (const [name, weapon, hands] of [
    ["sword", "broadsword", ["right"]], ["mace", "mace", ["right"]], ["morning star", "morning-star", ["right"]],
    ["spear", "spear", ["right", "left"]], ["dagger", "dagger", ["right"]], ["fist", null, []],
  ]) {
    // where the mind stops it: walking up from 5 m away
    const you = [0, 0, Clone.HOME[2] - 5];
    const far = viewOf(weapon, hands, Clone.HOME.slice(), you);
    const goal = Mind.decide(Mind.create(), far, knobs, 0, () => 0.5).goal;
    const off = Math.hypot(goal[0] - you[0], goal[1] - you[2]);
    assert.ok(Math.abs(off - Math.max(Mind.STAND_OFF * far.self.reach, 2 * Move.BODY_RADIUS)) < 1e-9, name);
    // standing there it attacks
    const there = viewOf(weapon, hands, Clone.HOME.slice(), [0, 0, Clone.HOME[2] - off]);
    const order = Mind.decide(Mind.create(), there, knobs, 0, () => 0.5).attack;
    assert.ok(order && order.kind === "light", `${name}: no attack at ${off.toFixed(2)} m`);
    // and its light swing, aimed at the chest, touches the player as the
    // game's frame-by-frame contact test judges it, whatever the frames'
    // phase, and the strike line it then sends names the player
    const c = cloneSwinging(weapon, "light", hands, off, 1000, REAL);
    for (const offset of [0, 4, 8, 12]) {
      const u = frameContact(c, offset);
      assert.ok(u >= 0, `${name} at its stand-off ${off.toFixed(2)} m (reach ${far.self.reach.toFixed(2)}) touches nothing (frames +${offset} ms)`);
      const now = c.swing.t0 + c.swing.windup + u * c.swing.active;
      c.f.angles = c.pose(now);
      const out = Bout.strikeLine(c.f, c.env, now, c.swing.row, u, false);
      assert.ok(out, `${name}: no strike line at u ${u.toFixed(2)}`);
      assert.deepEqual(out.targets.map((t) => t.body), [PLAYER], name);
    }
  }
});

test("the_clone_asks_no_swap_inside_a_reveal", () => {
  // unarmed next to its dropped sword while the player's cut on it runs:
  // its hands wait for that reveal, so it asks for nothing yet
  const [fp, fc] = twoCuts();
  const item = Pieces.FIRST_LOOSE + 7;
  fc.cut = null;
  assert.equal(Bout.takeLine(fc, item, null, Bout.cuts([fp, fc])), null);
  // the cut over: it asks, naming itself
  assert.equal(Bout.takeLine(fc, item, null, []), `swap 2 floor ${item}`);
  // one at a time: not while one awaits its reply; nothing asked, nothing sent
  assert.equal(Bout.takeLine(fc, item, { id: item, at: 0 }, []), null);
  assert.equal(Bout.takeLine(fc, null, null, []), null);
  // its own cut on the player holds the player's hands, not its own
  const [, fc2] = twoCuts();
  assert.equal(Bout.takeLine(fc2, item, null, [fc2.cut]), `swap 2 floor ${item}`);
});

test("the_fists_reach_is_judged_as_the_game_judges_contact", () => {
  // live, the bare fist does not land on a standing player at 0.8 m, and
  // does at 0.7 m (Task 4's review): the frame-by-frame test agrees, and
  // the fist's reach is no further than where it lands
  const at = (d) => frameContact(cloneSwinging(null, "light", [], d, 1000, REAL));
  assert.equal(at(0.8), -1);
  assert.ok(at(0.7) >= 0);
  assert.ok(reachOf(null, []) < 0.8);
});

test("an_order_never_replaces_another", () => {
  const f = Bout.fighter(CLONE, PLAYER);
  const heavy = { kind: "heavy", holdUntil: 2000, height: 1.3 }, light = { kind: "light", holdUntil: 1000, height: 1.3 };
  assert.equal(Bout.give(f, heavy), true);
  // L charging (its order waits or is held): K is ignored, the heavy still down
  assert.equal(Bout.give(f, light), false);
  assert.equal(f.order, heavy);
  const inp = Bout.input(f.order, 1500);
  assert.equal(inp.down("heavy"), true);
  // a swing running with no order: ignored too
  f.order = null;
  f.swing = { kind: "heavy" };
  assert.equal(Bout.give(f, light), false);
  assert.equal(f.order, null);
  // nothing running: taken
  f.swing = null;
  assert.equal(Bout.give(f, light), true);
  assert.equal(f.order, light);
});

test("the_clones_velocity_is_no_faster_than_it_walks", () => {
  const was = [0, 0, 4];
  // a walk: as moved
  assert.deepEqual(Bout.velocity(was, [0, 0, 4 - 0.016], 0.016, 1.6).map((x) => +x.toFixed(9)), [0, 0, -1]);
  // a little faster than it walks (a frame's jitter): clamped to its pace
  const v = Bout.velocity(was, [0, 0, 4 - 0.03], 0.016, 1.6);
  assert.ok(Math.abs(Math.hypot(...v) - 1.6) < 1e-9 && v[2] < 0);
  // a jump (a stance, a snapshot, R): none
  assert.deepEqual(Bout.velocity(was, [0, 0, -2], 0.016, 1.6), [0, 0, 0]);
  assert.deepEqual(Bout.velocity(was, [0, 0, 3.99], 0.016, 0), [0, 0, 0], "it cannot move: any move is a jump");
  assert.deepEqual(Bout.velocity(was, [0, 0, 3.99], 0, 1.6), [0, 0, 0], "no time");
  assert.deepEqual(Bout.velocity(was, was, 0.016, 1.6), [0, 0, 0]);
});

test("both_fighters_are_placed_from_the_frame", () => {
  // every frame (not only while a cut runs): a guard's push and a parry's
  // knock-back are worked out from where both stand (Bout.clashed)
  const fp = Bout.fighter(PLAYER, CLONE), fc = Bout.fighter(CLONE, PLAYER);
  const p = [1, 0, 2], v = [0.5, 0, 0];
  fc.position = [0, 0, 4];
  const clonePos = [0, 0, 4 - 0.016];
  Bout.place(fp, fc, p, v, clonePos, 0.016, 1.6);
  // the player's: its own place and velocity (the very arrays, as before)
  assert.equal(fp.position, p);
  assert.equal(fp.velocity, v);
  // the clone's: its velocity from how far it moved (Bout.velocity), its place a copy
  assert.deepEqual(fc.velocity.map((x) => +x.toFixed(9)), [0, 0, -1]);
  assert.deepEqual(fc.position, clonePos);
  assert.notEqual(fc.position, clonePos);
  // a jump (a stance, R): no velocity, the place taken
  Bout.place(fp, fc, p, v, [3, 0, 0], 0.016, 1.6);
  assert.deepEqual(fc.velocity, [0, 0, 0]);
  assert.deepEqual(fc.position, [3, 0, 0]);
});

// --- held weapons in the contact test and on the wire (3B-1, Task 3) ---

const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add3 = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const unit3 = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// The clone of the recorded scene (its sword in its right hand, carried),
// its bones and its held weapons as solids.
function armedClone() {
  const clone = cloneScene(), bones = Rig.matrices(rig, clone.root, clone.angles);
  const holds = holdsOf(CLONE, "broadsword", ["right"]), f = Bout.fighter(CLONE, PLAYER);
  return { clone, bones, holds, f, solids: Bout.solids(f, rig, bones, Bout.wielded(ARMS, holds, CLONE)) };
}

test("a_blade_that_meets_only_the_weapon_still_sends_a_strike", () => {
  // the player's light 4 m from the clone: its body is out of reach
  const clone = cloneScene(), { f, env, now, weapon } = player({ ...CASES[0], dist: 4 }, 0, clone);
  assert.equal(Bout.strikeLine(f, env, now, weapon, 0, true), null);
  // a weapon held across the path, between samples 5 and 6
  const samples = Attack.path(rig, f.root, f.angles, weapon, f.swing, 0, PATH_SAMPLES);
  const mid = (s) => [0, 1, 2].map((k) => (s.base[k] + s.tip[k]) / 2);
  const at = [0, 1, 2].map((k) => (mid(samples[5])[k] + mid(samples[6])[k]) / 2);
  const along = unit3(cross3(sub3(samples[5].tip, samples[5].base), sub3(mid(samples[6]), mid(samples[5]))));
  const solid = { base: add3(at, along, -0.3), tip: add3(at, along, 0.6), zones: [{ from: 0, to: 1, half: 0.002 }], hands: 1 };
  const reach = Cut.reach(weapon, VOXEL_MM, false);
  // frame by frame: the body is not touched, the weapon is
  assert.equal(Bout.firstTouch(samples[5], samples[6], [clone.body], reach), -1);
  const g = Bout.firstTouch(samples[5], samples[6], [clone.body], reach, [solid], weapon);
  assert.ok(g > 0 && g < 1, `met at ${g}`);
  const w = Bout.weaponTouch(samples[5], samples[6], [solid], weapon);
  assert.equal(w.u, g);
  assert.ok(Math.abs(w.along - 1 / 3) < 0.05, `along ${w.along}`);
  assert.equal(w.solid, 0);
  // the last stretch too (u from 0.5 to 1 here)
  assert.equal(Bout.lastTouch(samples[5], 0.5, samples[6], [clone.body], reach), -1);
  assert.ok(Math.abs(Bout.lastTouch(samples[5], 0.5, samples[6], [clone.body], reach, [solid], weapon) - (0.5 + 0.5 * g)) < 1e-12);
  // and the strike is sent, naming the clone posed (the server places its weapon)
  const out = Bout.strikeLine(f, { ...env, foe: { body: clone.body, solids: [solid], state: "C" } }, now, weapon, 0, true);
  assert.ok(out);
  assert.deepEqual(out.targets.map((t) => t.body), [CLONE]);
  assert.ok(out.targets[0].pose);
  assert.ok(!out.line.includes(" w "), "carried: no tail");
  // swinging: the tail says so
  const sw = Bout.strikeLine(f, { ...env, foe: { body: clone.body, solids: [solid], state: { attack: "heavy", chargePm: 250 } } }, now, weapon, 0, true);
  assert.ok(sw.line.endsWith(" w 1 2 S heavy 250"), sw.line.slice(-30));
  // a foe whose weapon is not on the path is not named
  const away = { ...solid, base: add3(solid.base, [0, 5, 0]), tip: add3(solid.tip, [0, 5, 0]) };
  assert.equal(Bout.strikeLine(f, { ...env, foe: { body: clone.body, solids: [away], state: "C" } }, now, weapon, 0, true), null);
});

test("a_carried_foe_leaves_the_players_lines_unchanged", () => {
  // the recorded lines with the clone's real carried sword as the foe's
  const { clone, solids } = armedClone();
  assert.equal(solids.length, 1);
  for (const c of CASES) for (const u of US) {
    const key = `${c.name}|${u}`, { f, env, now, weapon } = player(c, u, clone);
    const out = Bout.strikeLine(f, { ...env, foe: { body: clone.body, solids, state: "C" } }, now, weapon, u, u === 0);
    assert.equal(out.line, recorded[key], key);
  }
});

test("gloves_are_two_solids", () => {
  const { clone, bones } = armedClone(), f = Bout.fighter(CLONE, PLAYER);
  const holds = new Map([[`${CLONE}:0`, { item: 5, weapon: "gloves" }], [`${CLONE}:1`, { item: 5, weapon: "gloves" }]]);
  const held = Bout.wielded(REAL, holds, CLONE);
  assert.deepEqual(held.map((h) => [h.hand, h.grip]), [["left", 1], ["right", 1]]);
  const s = Bout.solids(f, rig, bones, held);
  assert.equal(s.length, 2);
  for (const [i, hand] of [[0, "left"], [1, "right"]]) {
    const b = Attack.blade(rig, bones, REAL.weapons.gloves, hand);
    assert.deepEqual(s[i].base, b.base);
    assert.deepEqual(s[i].tip, b.tip);
    assert.equal(s[i].hands, 1);
    assert.deepEqual(s[i].zones, [{ from: 0, to: 1, half: 0.042 }]);
  }
  assert.ok(Math.hypot(...sub3(s[0].base, s[1].base)) > 0.1, "one at each hand");
  // one glove worn: one solid
  assert.equal(Bout.solids(f, rig, bones, Bout.wielded(REAL, new Map([[`${CLONE}:1`, { item: 5, weapon: "gloves" }]]), CLONE)).length, 1);
  // f.bones when no bones are given
  assert.deepEqual(Bout.solids({ ...f, bones }, rig, null, held), s);
  void clone;
});

test("an_unarmed_body_has_no_solid", () => {
  const { bones, f } = armedClone();
  assert.deepEqual(Bout.wielded(REAL, new Map(), CLONE), []);
  assert.deepEqual(Bout.wielded(REAL, null, CLONE), []);
  assert.deepEqual(Bout.solids(f, rig, bones, Bout.wielded(REAL, new Map(), CLONE)), []);
  assert.deepEqual(Bout.solids(f, rig, bones, null), []);
  // and nothing to meet: the contact test is the body's alone
  const blade = { base: [0, 1, 0], tip: [0, 2, 0] };
  assert.equal(Bout.weaponTouch(null, blade, [], REAL.weapons.broadsword), null);
  // an armed body not posed has none either
  assert.deepEqual(Bout.solids(f, rig, null, Bout.wielded(ARMS, holdsOf(CLONE, "broadsword", ["right"]), CLONE)), []);
  // a weapon in two hands is one solid, held by the right, two hands on it
  const two = Bout.wielded(REAL, holdsOf(CLONE, "spear", ["right", "left"]), CLONE);
  assert.deepEqual(two.map((h) => [h.hand, h.grip]), [["right", 2]]);
  assert.equal(Bout.solids(f, rig, bones, two)[0].hands, 2);
  // one in the left hand is placed in the left hand
  const left = Bout.wielded(REAL, holdsOf(CLONE, "broadsword", ["left"]), CLONE);
  assert.deepEqual(left.map((h) => h.hand), ["left"]);
  assert.deepEqual(Bout.solids(f, rig, bones, left)[0].base, Attack.blade(rig, bones, REAL.weapons.broadsword, "left").base);
});

test("the_handle_is_not_part_of_the_solid", () => {
  const { clone, solids } = armedClone(), s = solids[0], sword = ARMS.weapons.broadsword;
  const d = unit3(sub3(s.tip, s.base));
  // the solid runs from the base (grip_mm ahead of the palm) to the tip
  assert.ok(Math.abs(Math.hypot(...sub3(s.tip, s.base)) - 0.9) < 1e-6);
  const palm = add3(s.base, d, -sword.grip_mm / 1000);
  // a blade swept across the grip, through the fingers' place between the
  // palm and the base
  const e = unit3(cross3(d, [0, 1, 0])), n = cross3(d, e);
  const across = (p, off) => ({ base: add3(add3(p, e, -0.15), n, off), tip: add3(add3(p, e, 0.15), n, off) });
  const handle = add3(palm, d, 0.04);
  const reach = Cut.reach(sword, VOXEL_MM, false);
  const g = Bout.firstTouch(across(handle, -0.1), across(handle, 0.1), [clone.body], reach, solids, sword);
  assert.ok(g >= 0, "the fingers are touched");
  assert.equal(Bout.weaponTouch(across(handle, -0.1), across(handle, 0.1), solids, sword), null, "the handle is not met");
  assert.equal(Bout.firstTouch(across(handle, -0.1), across(handle, 0.1), [clone.body], reach), g, "the body's touch, as without the weapon");
  // the same sweep a third of the way up the blade meets the weapon there
  const up = Bout.weaponTouch(across(add3(s.base, d, 0.3), -0.1), across(add3(s.base, d, 0.3), 0.1), solids, sword);
  assert.ok(up && Math.abs(up.along - 1 / 3) < 0.01 && Math.abs(up.u - 0.5) < 0.05, JSON.stringify(up));
});

test("the_weapon_state_follows_the_swing", () => {
  const f = Bout.fighter(CLONE, PLAYER);
  assert.equal(Bout.weaponState(f, 0), "C");
  assert.equal(Bout.weaponState(null, 0), "C");
  // windup 100, held (charge) to 600 of a 900 ms charge, active 200, recover 300
  f.swing = { kind: "heavy", attack: "heavy-2h", t0: 1000, windup: 100, held: false, holdMs: 500, chargeMs: 900, charge: 0.5, active: 200, recover: 300, stoppedAt: null };
  const at = (t) => Bout.weaponState(f, t);
  assert.deepEqual(at(1050), { attack: "heavy-2h", chargePm: 500 });
  assert.deepEqual(at(1300), { attack: "heavy-2h", chargePm: 500 }); // (its hold)
  assert.deepEqual(at(1700), { attack: "heavy-2h", chargePm: 500 }); // active
  assert.equal(at(1850), "C"); // recovering
  assert.equal(at(5000), "C"); // done
  f.swing.stoppedAt = 0.3; // stopped (by flesh; by a clash, ruling R2)
  assert.equal(at(1700), "C");
  // the plain kind when the grip has no other name; a held charge counted now
  f.swing = { kind: "light", t0: 0, windup: 100, held: true, chargeMs: 1000, active: 100, recover: 100, stoppedAt: null };
  assert.deepEqual(Bout.weaponState(f, 350), { attack: "light", chargePm: 250 });
});

// --- weapons clashing: the halt, the pause and the give (3B-1 Task 4) ---

// Fighters `fp` and `fc` each swinging a light (windup 100, active 200,
// recover 300) begun at `t0`, each with a pending cut sent at the contact
// (u 0 to 1), as clashes find them.
function clashPair(t0 = 850) {
  const [fp, fc] = twoCuts();
  for (const f of [fp, fc]) Object.assign(f.swing, { kind: "light", t0, windup: 100, held: false, holdMs: 0, charge: 0, chargeMs: 900, active: 200, recover: 300 });
  for (const f of [fp, fc]) f.cut.sentAt = t0 + 100;
  return [fp, fc];
}
const clashMsg = (outcome, atPm = 0, attacker = PLAYER, defender = CLONE) => ({ type: "clash", attacker, defender, outcome, atPm, leftPm: outcome === "T" ? 600 : 0, dir: [0, 0, -1000] });

test("through_gives_the_defenders_weapon_and_halts_its_swing", () => {
  const now = 1000, fighters = clashPair(); // (both 0.25 into their active stage)
  const [fp, fc] = fighters, msg = clashMsg("T");
  // what it does, without doing it
  const out = Bout.clashed(fighters, msg, now);
  assert.deepEqual(out.halts, [CLONE]);
  assert.deepEqual(out.pauses.slice().sort(), [PLAYER, CLONE].sort());
  assert.equal(out.gives.length, 1);
  assert.deepEqual(out.gives[0], { id: CLONE, dir: [0, 0, -1], since: now, share: 1 });
  assert.equal(fc.swing.stoppedAt, null);
  assert.equal(fc.give, null);
  // done: the defender's swing halts where it is, the attacker's goes on;
  // both pause, the defender's weapon gives
  Bout.showClash(fighters, msg, now, 60);
  assert.ok(Math.abs(fc.swing.stoppedAt - 0.25) < 1e-9, `${fc.swing.stoppedAt}`);
  assert.deepEqual(fc.swing.pause, { from: now, until: now + 60 });
  assert.equal(fp.swing.stoppedAt, null);
  assert.deepEqual(fp.swing.pause, { from: now, until: now + 60 });
  assert.equal(fc.give.share, 1);
  assert.equal(fp.give, null);
  assert.equal(Bout.weaponState(fc, now), "C"); // (ruling R2)
  // a carried weapon only gives
  const [ap, ac] = clashPair();
  ac.swing = null;
  const carried = Bout.clashed([ap, ac], msg, now);
  assert.deepEqual(carried.halts, []);
  assert.deepEqual(carried.pauses, [PLAYER]);
  assert.deepEqual(carried.gives.map((g) => g.id), [CLONE]);
  // a defender still in its hold (a heavy charging) is let go, stopped at
  // the start of its active stage
  const [hp, hc] = clashPair();
  Object.assign(hc.swing, { t0: 800, held: true });
  Bout.showClash([hp, hc], msg, now, 60);
  assert.equal(hc.swing.held, false);
  assert.equal(hc.swing.stoppedAt, 0);
  assert.equal(Bout.weaponState(hc, now), "C");
});

test("stopped_halts_the_attacker_only", () => {
  const now = 1000, fighters = clashPair(), [fp, fc] = fighters, msg = clashMsg("S", 500);
  const out = Bout.clashed(fighters, msg, now);
  assert.deepEqual(out.halts, [PLAYER]);
  assert.deepEqual(out.gives.map((g) => g.id), [CLONE]);
  assert.ok(out.gives[0].share > 0 && out.gives[0].share < 1, "a little");
  Bout.showClash(fighters, msg, now, 60);
  // stopped where the meeting is along the sent path (u 0..1 here)
  assert.equal(fp.swing.stoppedAt, Cut.stopAt(0, 500, 0.25, 1));
  assert.deepEqual(fp.swing.pause, { from: now, until: now + 60 });
  assert.equal(fc.swing.stoppedAt, null);
  assert.equal(fp.give, null);
  // the clone's test strike (no fighter's swing) halts no swing of the clone's
  const [tp, tc] = clashPair();
  assert.deepEqual(Bout.clashed([tp, tc], clashMsg("S", 0, CLONE, PLAYER), now, Bout.testTag()).halts, []);
});

test("a_stopped_attacker_reads_carried_in_the_winners_line", () => {
  // on S the server does not record the winner: its own strike resolves
  // normally, so the loser must read carried at once, before its `struck`
  const now = 1000, fighters = clashPair(), [fp] = fighters;
  assert.notEqual(Bout.weaponState(fp, now), "C");
  Bout.showClash(fighters, clashMsg("S", 0), now, 60);
  assert.equal(Bout.weaponState(fp, now), "C");
  assert.equal(Bout.weaponState(fp, now + 1), "C");
});

test("both_halts_both", () => {
  const now = 1000, fighters = clashPair(), [fp, fc] = fighters, msg = clashMsg("B", 0);
  const out = Bout.clashed(fighters, msg, now);
  assert.deepEqual(out.halts.slice().sort(), [PLAYER, CLONE].sort());
  Bout.showClash(fighters, msg, now, 60);
  for (const f of fighters) {
    assert.ok(f.swing.stoppedAt !== null);
    assert.deepEqual(f.swing.pause, { from: now, until: now + 60 });
    assert.equal(Bout.weaponState(f, now), "C");
  }
  // each weapon gives back from the other
  assert.deepEqual(fc.give.dir, [0, 0, -1]);
  assert.deepEqual(fp.give.dir, [0, 0, 1]);
});

test("the_give_decays_to_nothing", () => {
  const g = { id: CLONE, dir: [0, 0, -1], since: 1000, share: 1 };
  assert.equal(Bout.giving(g, 1000, 250), 1);
  const a = Bout.giving(g, 1050, 250), b = Bout.giving(g, 1125, 250);
  assert.ok(a < 1 && b < a && b > 0, `${a} ${b}`);
  assert.equal(Bout.giving(g, 1250, 250), 0);
  assert.equal(Bout.giving(g, 9000, 250), 0);
  assert.equal(Bout.giving(null, 1000, 250), 0);
  assert.equal(Bout.giving(g, 1000, 0), 0);
  assert.equal(Bout.giving({ ...g, share: 0.4 }, 1000, 250), 0.4);
});

const copyAngles = (a) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v && v.slice ? v.slice() : v]));
test("the_arm_gives_along_the_knock_within_its_limits", () => {
  const { clone, holds } = armedClone(), row = Weapons.swingFor(ARMS, holds, CLONE, "light").row;
  const a = copyAngles(clone.angles), was = copyAngles(a), dir = [1, 0, 0];
  // no give: not a bit changed
  Attack.give(rig, a, row, "right", clone.root, dir, 0);
  assert.deepEqual(a, was);
  // a full give: the tip moves along the knock, the joints inside their limits
  const tip = (x) => Attack.blade(rig, Rig.matrices(rig, clone.root, x), row, "right").tip;
  Attack.give(rig, a, row, "right", clone.root, dir, 1);
  const moved = sub3(tip(a), tip(was));
  assert.ok(moved[0] > 0.1, `moved ${moved}`);
  assert.deepEqual(Rig.clamp(rig, copyAngles(a)), a);
  // only the weapon arm gives
  for (const k of Object.keys(was)) if (!/right-(arm|hand)/.test(k)) assert.deepEqual(a[k], was[k], k);
});

test("a_clashed_refusal_is_quiet", () => {
  const [fp] = twoCuts();
  assert.equal(window.Mortal.quietRefusal("strike: clashed"), true);
  assert.equal(Bout.refusal(Bout.tag(fp), "strike: clashed", PLAYER), "quiet");
});

test("the_mind_pauses_after_a_clash_stops_its_swing", () => {
  const knobs = { light: 1, heavy: 0, charged: 0, pauseMin: 400, pauseMax: 400, chargeMs: 800 };
  const fighters = clashPair(), [, fc] = fighters, now = 1000;
  const viewNow = () => {
    const v = Bout.view(fc, true, { pos: [0, 0, 0], yaw: 0, radius: 0.3 }, { pos: [0, 0, -1.2], radius: 0.3 }, [], rig);
    v.self.reach = 1.4;
    v.self.armed = true;
    return v;
  };
  const m = Mind.create();
  // the clash halts its swing: it is still its swing, so no new attack
  Bout.showClash(fighters, clashMsg("B", 0), now, 60);
  assert.equal(Mind.decide(m, viewNow(), knobs, now + 100, () => 0.5).attack, null);
  // it runs out as any swing (its clock held by the pause), then the mind
  // waits its pause as after any attack
  fc.swing.t0 += 60; // (holdClock over the pause)
  const over = Attack.activeEnd(fc.swing) + fc.swing.recover;
  assert.equal(over, 850 + 60 + 100 + 200 + 300);
  assert.equal(Attack.phase(fc.swing, over).stage, "done");
  fc.swing = null;
  Mind.swung(m, over, knobs, () => 0.5);
  assert.equal(Mind.decide(m, viewNow(), knobs, over + 399, () => 0.5).attack, null);
  assert.ok(Mind.decide(m, viewNow(), knobs, over + 400, () => 0.5).attack);
});

test("a_clash_and_a_struck_stop_the_swing_once", () => {
  const now = 1000, fighters = clashPair(), [fp, fc] = fighters;
  Bout.showClash(fighters, clashMsg("S", 500), now, 60);
  const stopped = fp.swing.stoppedAt, pause = { ...fp.swing.pause };
  // its `struck`, carrying the same stop, answers the cut and stops nothing again
  const c = Bout.answer(fighters, Bout.tag(fp), { stoppedPm: 500, pieces: [] }, now + 20, 60);
  assert.equal(c, fp.cut);
  assert.equal(fp.cut.pending, false);
  assert.equal(fp.swing.stoppedAt, stopped);
  assert.deepEqual(fp.swing.pause, pause);
  // on B the defender's own strike, if it went, is refused (quiet); a
  // struck for it still stops nothing twice
  const [bp, bc] = clashPair();
  Bout.showClash([bp, bc], clashMsg("B", 0), now, 60);
  const was = bc.swing.stoppedAt;
  Bout.answer([bp, bc], Bout.tag(bc), { stoppedPm: 900, pieces: [] }, now + 30, 60);
  assert.equal(bc.swing.stoppedAt, was);
  assert.deepEqual(bc.swing.pause, { from: now, until: now + 60 });
  // a swing no clash stopped is stopped by its struck as before
  void fc;
  const [sp, sc] = clashPair();
  Bout.answer([sp, sc], Bout.tag(sp), { stoppedPm: 500, pieces: [] }, now, 60);
  assert.equal(sp.swing.stoppedAt, Cut.stopAt(0, 500, 0.25, 1));
});

test("closing_the_socket_forgets_gives", () => {
  const now = 1000, fighters = clashPair(), replies = Cut.replies();
  Bout.showClash(fighters, clashMsg("B", 0), now, 60);
  assert.ok(fighters.every((f) => f.give));
  Bout.closed(replies, fighters);
  assert.ok(fighters.every((f) => f.give === null));
});

test("a_clash_sounds_at_the_hand_that_holds_the_weapon", () => {
  // where the clash noise falls back to when the blow has no point of its
  // own: the hand that holds the struck weapon (a weapon in two hands, the
  // right; holding nothing, none)
  assert.equal(Bout.weaponHand(REAL, holdsOf(CLONE, "broadsword", ["left"]), CLONE), "left");
  assert.equal(Bout.weaponHand(REAL, holdsOf(CLONE, "broadsword", ["right"]), CLONE), "right");
  assert.equal(Bout.weaponHand(REAL, holdsOf(CLONE, "spear", ["right", "left"]), CLONE), "right");
  assert.equal(Bout.weaponHand(REAL, new Map(), CLONE), null);
});

test("a_crouched_players_chest_is_aimed_lower", () => {
  // the middle of the chest as posed (Bout.chestOf, what main.js's
  // playerAim and mindView read): crouched, the drop lower, and the
  // clone's aim at it with it
  const root = { pos: [0, 0, Clone.HOME[2] - 1.2], yaw: Math.PI, pitch: 0, roll: 0, lift: 0 };
  const torso = rig.parts.findIndex((p) => p.id === "torso"), neck = rig.parts.findIndex((p) => p.id === "neck");
  const chestAt = (crouch) => Bout.chestOf(Rig.matrices(rig, root, Rig.clamp(rig, Motion.angles(rig, { ...standingPose(root), crouch }, Rig.zero(rig)))), torso, neck);
  const up = chestAt(0), down = chestAt(0.3);
  assert.ok(Math.abs(up - playerAhead(1.2).chest) < 1e-9, `standing, the chest as before: ${up}`);
  assert.ok(Math.abs(up - down - 0.3) < 0.005, `crouched ${down.toFixed(3)} vs standing ${up.toFixed(3)}`);
  assert.ok(Math.abs(Bout.aimHeight(true, up, 0, 0) - Bout.aimHeight(true, down, 0, 0) - 0.3) < 0.005, "aimed the drop lower");
  console.log(`# the player's chest: standing ${up.toFixed(3)} m, crouched ${down.toFixed(3)} m`);
  // nothing posed yet, or no such bones: unknown
  assert.equal(Bout.chestOf(null, torso, neck), null);
  assert.equal(Bout.chestOf(new Float32Array(16 * rig.bones.length), -1, neck), null);
  assert.equal(Bout.chestOf(new Float32Array(16 * rig.bones.length), torso, -1), null);
});

// ---- the crouching clone over a downed player (3B-2 Task 2, fix round 1) ----
load(["crouch.js"]);
const { Crouch } = window;
// The player's body (fixtures/clone.bin) with a leg cut as its posture
// needs (kneeling: the right shin; sitting: the right thigh; dragging:
// both shins), settled in that posture at `pos` facing `yaw`, posed and
// placed as main.js places it: { body (placed: centre, top), chest, pos }.
// With `wounded` nothing is cut: the legs are whole and only unusable (a
// wound took the leg's stand from the caps, as the clone's own blows did in
// every downed player of Task 6's play: 4 lying, 0 kneeling, in 7 runs).
function downedPlayer(which, pos, yaw, wounded = false) {
  const ids = rig.parts.map((p) => p.id), legPart = (side) => ids.indexOf(`${side}-leg`), footPart = (side) => ids.indexOf(`${side}-foot`);
  const knee = SKIN.splits.find((sp) => sp.part === legPart("left")).below;
  const shin = (side) => (v) => v.part === footPart(side) || (v.part === legPart(side) && v.y < knee - 8);
  const thigh = (side) => (v) => v.part === footPart(side) || (v.part === legPart(side) && v.y < knee + 6);
  const cut = { [Clone.KNEELING]: shin("right"), [Clone.SITTING]: thigh("right"), [Clone.DRAGGING]: (v) => shin("right")(v) || shin("left")(v) }[which];
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) if (wounded || !cut(v)) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  const rigid = Cut.rigid(set, SKIN, VOXEL_MM / 1000);
  const s = {
    pos, yaw, speed: 0, stride: 0, air: 0, boost: 0, t: 1, vy: 0, look: { yaw: 0, pitch: 0 }, travel: [0, 1], lame: 1, hands: [true, true],
    hull: Motion.hull(rig, rigid, VOXEL_MM / 2000), down: true, downFor: 3, stand: which === Clone.DRAGGING ? [false, false] : [true, false],
  };
  Motion.settle(s, which, "forward");
  const a = Motion.angles(rig, s, Rig.zero(rig));
  Motion.floor(rig, s, a);
  const root = Motion.root(s, a), bones = Rig.matrices(rig, root, a);
  const w = Cut.place(rigid, bones), half = VOXEL_MM / 2000, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < rigid.count; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[3 * i + k]); hi[k] = Math.max(hi[k], w[3 * i + k]); }
  const body = { id: PLAYER, rigid, placed: true, centre: [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2), radius: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + half * Math.sqrt(3), top: hi[1] + half };
  const torso = rig.parts.findIndex((p) => p.id === "torso"), neck = rig.parts.findIndex((p) => p.id === "neck");
  return { body, chest: Bout.chestOf(bones, torso, neck), pos, head: boneAt(bones, "head") };
}
// The fighting clone over that downed player, as its mind places and aims
// it: walked from `from` to its goal, facing where it says; its light swing
// of `weapon` begun crouched (the crouch's drop, aimed Crouch.aimHeight) and
// let go at once; whether it touches the body by the game's contact test
// (frameContact) at each frame phase in `offsets` (ms).
function downedStrike(weapon, hands, which, yaw, offsets = [0, 4, 8, 12], wounded = false) {
  const knobs = { light: 1, heavy: 0, charged: 0, pauseMin: 0, pauseMax: 0, chargeMs: 900 };
  const p = downedPlayer(which, [0, 0, 0], yaw, wounded), holds = weapon ? holdsOf(CLONE, weapon, hands) : new Map();
  const held = Weapons.swingFor(REAL, holds, CLONE, "light");
  const you = { pos: p.pos, posture: which, caps: null, radius: Move.BODY_RADIUS, chest: p.chest, top: p.body.top, centre: p.body.centre, head: p.head };
  const f = Bout.fighter(CLONE, PLAYER);
  const seen = (pos, yawNow) => Bout.view(f, true, { pos, yaw: yawNow, posture: 0, caps: null, held, radius: Move.BODY_RADIUS }, you, [], rig);
  const walk = Mind.decide(Mind.create(), seen([0, 0, 3], 0), knobs, 0, () => 0.5);
  const at = [walk.goal[0], 0, walk.goal[1]], view = seen(at, walk.face), d = Mind.decide(Mind.create(), view, knobs, 0, () => 0.5);
  const drop = Crouch.DEFAULTS.drop, root = { pos: at, yaw: d.face, pitch: 0, roll: 0, lift: 0 };
  const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(held.row, held.grip), "light");
  const swing = d.attack && Bout.begin(f, held, "light", variant, 1000, CHARGING, { height: Crouch.aimHeight(d.attack.height, drop), feet: 0 }, rig);
  const result = { attack: !!d.attack, crouch: d.crouch, top: p.body.top, aim: d.attack ? d.attack.height : NaN, off: Math.hypot(at[0] - p.body.centre[0], at[2] - p.body.centre[2]), touches: [] };
  if (!swing) return result;
  Attack.release(swing, 1001);
  f.swing = swing;
  f.root = root;
  const s = { ...standingPose(root), crouch: drop };
  const pose = (t) => Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), holds, null, t, held.bare ? null : held.row, held.grip === 2, held.grip, swing);
  const c = { f, swing, pose, env: { bodies: Bout.placed([p.body], f, () => undefined) } };
  result.touches = offsets.map((o) => frameContact(c, o));
  return result;
}

test("a_crouched_clones_light_swing_passes_through_a_downed_body", () => {
  // kneeling, sitting and dragging itself (lying), turned four ways to the
  // clone: the sword's light slash, at the mind's stand-off for a downed
  // player and aimed into the body, touches a kneeling or sitting body at
  // every frame phase, and a lying one at most of them. The mace,
  // the spear and the dagger are reported.
  const NAMES = { [Clone.KNEELING]: "kneeling", [Clone.SITTING]: "sitting", [Clone.DRAGGING]: "lying" };
  const report = [];
  for (const [name, weapon, hands] of [["sword", "broadsword", ["right"]], ["mace", "mace", ["right"]], ["spear", "spear", ["right", "left"]], ["dagger", "dagger", ["right"]]]) {
    const by = [];
    for (const which of [Clone.KNEELING, Clone.SITTING, Clone.DRAGGING]) {
      let hit = 0, all = 0;
      for (const yaw of [Math.PI, Math.PI / 2, 0, -Math.PI / 2]) {
        const r = downedStrike(weapon, hands, which, yaw);
        assert.ok(r.attack && r.crouch, `${name} ${NAMES[which]} facing ${yaw.toFixed(2)}: it attacks, crouched`);
        assert.ok(r.aim <= Mind.DOWN_AIM * r.top + 1e-9, `${name} ${NAMES[which]}: aimed into the body (${r.aim.toFixed(2)} m, top ${r.top.toFixed(2)})`);
        all += r.touches.length;
        hit += r.touches.filter((u) => u >= 0).length;
        // (the sword on a lying body touches only near the end of its
        // slash, u 0.92-0.95, where the chord between two frames can pass
        // over the curve: at some frame phases it misses, as the game's own
        // test would; at least half of them touch, and 13 of the 16 in all
        // since the clone keeps its hull clear of the downed head (the
        // final review's Important 1; 14 before). The table then: sword
        // kneeling 16, sitting 16, lying 13; mace 16, 16, 16; spear 12, 16,
        // 0; dagger 12, 12 (16 before), 0)
        const touched = r.touches.filter((u) => u >= 0).length, need = which === Clone.DRAGGING ? 2 : 4;
        if (weapon === "broadsword") assert.ok(touched >= need, `sword ${NAMES[which]} facing ${yaw.toFixed(2)}: ${touched} of 4 frame phases touch, ${r.off.toFixed(2)} m from the body's middle (${r.touches.map((u) => u.toFixed(2))})`);
      }
      if (weapon === "broadsword" && which === Clone.DRAGGING) assert.ok(hit >= 13, `sword lying: ${hit} of ${all}`);
      by.push(`${NAMES[which]} ${hit}/${all}`);
    }
    report.push(`${name}: ${by.join(", ")}`);
  }
  console.log(`# the crouched clone's light swing on a downed player (touches / frame phases × 4 facings): ${report.join("; ")}`);
});

test("a_crouched_clones_light_swing_on_a_downed_body_with_whole_legs", () => {
  // the downed body as play made it (Task 6): legs whole, only unusable
  // (kneeling: one; lying: both), turned four ways. Its top: kneeling
  // 1.345 m as with the shin cut; lying 0.390 m (0.383 with the shins cut;
  // 0.486 with one hand that no longer works). The lying players of Task
  // 6's play measured 0.557-0.572 m (one hand working, the held weapon's
  // carried arm, not posed here); none knelt in 7 runs, and Task 2's
  // kneeling top of 0.861 m came from a shin cut by a forced low aim. The
  // sword touches a kneeling body at every frame phase and a lying one at
  // 12 or more of 16.
  const NAMES = { [Clone.KNEELING]: "kneeling", [Clone.DRAGGING]: "lying" };
  const report = [];
  for (const [name, weapon, hands] of [["sword", "broadsword", ["right"]], ["mace", "mace", ["right"]], ["spear", "spear", ["right", "left"]], ["dagger", "dagger", ["right"]]]) {
    const by = [];
    for (const which of [Clone.KNEELING, Clone.DRAGGING]) {
      let hit = 0, all = 0, top = 0;
      for (const yaw of [Math.PI, Math.PI / 2, 0, -Math.PI / 2]) {
        const r = downedStrike(weapon, hands, which, yaw, [0, 4, 8, 12], true);
        top = r.top;
        all += r.touches.length;
        hit += r.touches.filter((u) => u >= 0).length;
      }
      by.push(`${NAMES[which]} (top ${top.toFixed(3)} m) ${hit}/${all}`);
      if (weapon === "broadsword") assert.ok(hit >= (which === Clone.KNEELING ? 16 : 12), `sword ${NAMES[which]}, legs whole: ${hit} of ${all}`);
    }
    report.push(`${name}: ${by.join(", ")}`);
  }
  console.log(`# whole legs: ${report.join("; ")}`);
});

// The clone's stand-off over a downed player against main.js's head push
// (final review, Important 1): the mind's goal keeps the clone's hull
// clear of the downed head by Mortal.HEAD_MARGIN (+ Mind.HEAD_SLACK), so
// the push never runs and the two never chase each other.
const DOWNED = [[Clone.KNEELING, "kneeling"], [Clone.SITTING, "sitting"], [Clone.DRAGGING, "lying"]];
const FACINGS = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];
const pushRadius = () => Move.BODY_RADIUS + Mortal.HEAD_MARGIN;
// The mind's view of a downed player `p` (downedPlayer's, moved by `shift`
// [x, z]) from a clone holding `weapon` at `at` facing `yaw`; `head`
// false leaves the head out (the mind before the fix).
function downedView(p, which, shift, weapon, hands, at, yaw, head = true) {
  const holds = holdsOf(CLONE, weapon, hands), held = Weapons.swingFor(REAL, holds, CLONE, "light");
  const mv = (q) => [q[0] + shift[0], q[1], q[2] + shift[1]];
  const you = { pos: mv(p.pos), posture: which, caps: null, radius: Move.BODY_RADIUS, chest: p.chest, top: p.body.top, centre: mv(p.body.centre), head: head ? mv(p.head) : null };
  return Bout.view(Bout.fighter(CLONE, PLAYER), true, { pos: at, yaw, posture: 0, caps: null, held, radius: Move.BODY_RADIUS }, you, [], rig);
}
const KNOBS_DOWN = { light: 1, heavy: 0, charged: 0, pauseMin: 0, pauseMax: 0, chargeMs: 900 };

test("the_clones_stand_off_over_a_downed_player_clears_the_head_push", () => {
  // every downed posture, turned four ways, the clone coming from four
  // sides 3 m off, with each weapon: its goal is outside the push's radius
  for (const [which, name] of DOWNED) for (const yaw of FACINGS) {
    const p = downedPlayer(which, [0, 0, 0], yaw, true);
    for (const [weapon, hands] of [["broadsword", ["right"]], ["mace", ["right"]], ["spear", ["right", "left"]], ["dagger", ["right"]]]) for (const from of FACINGS) {
      const at = [3 * Math.sin(from), 0, 3 * Math.cos(from)];
      const d = Mind.decide(Mind.create(), downedView(p, which, [0, 0], weapon, hands, at, 0), KNOBS_DOWN, 0, () => 0.5);
      const clear = Math.hypot(d.goal[0] - p.head[0], d.goal[1] - p.head[2]);
      assert.ok(clear >= pushRadius() + Mind.HEAD_SLACK - 1e-9, `${name} facing ${yaw.toFixed(2)}, ${weapon} from ${from.toFixed(2)}: the goal is ${clear.toFixed(3)} m from the head (push radius ${pushRadius().toFixed(2)})`);
    }
  }
});

// The mind and main.js's head push driven together for `seconds` of 60 Hz
// frames with no key held: the clone walks to its goal (clone.walk_mm_s,
// 1.6 m/s, straight), the downed body is eased back along its facing
// while its head is inside the push's radius (Mortal.headClear, HEAD_PUSH
// 1.5 m/s). How far the downed body moved (m).
function downedDrift(which, yaw, from, seconds, head = true) {
  const p = downedPlayer(which, [0, 0, 0], yaw, true), dt = 1 / 60, back = [Math.sin(yaw), Math.cos(yaw)];
  const shift = [0, 0], clone = [3 * Math.sin(from), 0, 3 * Math.cos(from)];
  for (let t = 0; t < seconds; t += dt) {
    const d = Mind.decide(Mind.create(), downedView(p, which, shift, "broadsword", ["right"], clone, 0, head), KNOBS_DOWN, 0, () => 0.5);
    const gx = d.goal[0] - clone[0], gz = d.goal[1] - clone[2], gl = Math.hypot(gx, gz), step = Math.min(gl, 1.6 * dt);
    if (gl > 1e-9) { clone[0] += (gx / gl) * step; clone[2] += (gz / gl) * step; }
    const hd = [p.head[0] + shift[0], p.head[2] + shift[1]];
    const push = Math.min(Mortal.headClear(hd, [clone[0], clone[2]], back, pushRadius()), 1.5 * dt);
    shift[0] += back[0] * push;
    shift[1] += back[1] * push;
  }
  return Math.hypot(shift[0], shift[1]);
}

test("a_downed_player_is_not_pushed_by_the_clone_over_it", () => {
  // 6 s of frames, every downed posture turned four ways, the clone coming
  // from in front of the body and from its head's side: the body stays put
  // (the mind before the fix, with no head in its view, pushed it: reported)
  const before = [];
  for (const [which, name] of DOWNED) for (const yaw of FACINGS) for (const from of [0, yaw]) {
    const moved = downedDrift(which, yaw, from, 6);
    assert.ok(moved < 0.005, `${name} facing ${yaw.toFixed(2)}, the clone from ${from.toFixed(2)}: pushed ${moved.toFixed(3)} m`);
    before.push(downedDrift(which, yaw, from, 6, false));
  }
  console.log(`# without the head in the mind's view the downed body moved up to ${Math.max(...before).toFixed(2)} m in 6 s (${before.filter((m) => m > 0.05).length} of ${before.length} cases over 5 cm)`);
});

// --- the guard in play (3B-2 Task 5) ---

load(["guard.js"]);
const { Guard } = window;
// The way from `from` to `to` on the floor, unit ([x, 0, z]).
const unitAway = (from, to) => { const x = to[0] - from[0], z = to[2] - from[2], l = Math.hypot(x, z); return [x / l, 0, z / l]; };

test("a_blocked_blow_pushes_the_blocker_away_from_the_attacker", () => {
  // the owner: "I'd expect to be pushed back slightly". The clone's slash
  // travels across the blocker (the frame's direction mostly sideways),
  // and the push goes straight back from the attacker, none of it sideways
  const now = 1000, fighters = clashPair(), [fp, fc] = fighters;
  fc.swing = null;
  fp.position = [0, 0, -1.2];
  fc.position = [0.3, 0, 0];
  const msg = { ...clashMsg("S", 400), dir: [-835, -533, -136], guard: { pushMm: 87, openMs: 0 } };
  const out = Bout.clashed(fighters, msg, now, Bout.tag(fp));
  const away = unitAway(fp.position, fc.position);
  assert.deepEqual(out.guard.away, away);
  const g = Guard.create(CLONE);
  Guard.hit(g, out.guard, out.guard.away, out.guard.at, out.guard.dir);
  const step = Guard.pushStep(g, out.guard.at, out.guard.at + 10000, 250);
  const along = step[0] * away[0] + step[1] * away[2], side = step[0] * -away[2] + step[1] * away[0];
  assert.ok(Math.abs(along - 0.087) < 1e-9, `pushed ${along} m back`);
  assert.ok(Math.abs(side) < 1e-9, `pushed ${side} m sideways`);
  // the blow's own travel was 98 % sideways to that line
  const h = Math.hypot(-835, -136), cross = Math.abs((-835 / h) * -away[2] + (-136 / h) * away[0]);
  assert.ok(cross > 0.9, `the blow ran across: ${cross}`);
  // with no place known for either, the push falls back to the blow's way on the floor
  fp.position = fc.position = null;
  const plain = Bout.clashed(fighters, msg, now, Bout.tag(fp)).guard.away;
  assert.ok(Math.abs(plain[0] - -835 / h) < 1e-9 && plain[1] === 0 && Math.abs(plain[2] - -136 / h) < 1e-9, `${plain}`);
});

test("a_clash_on_a_guard_reports_the_push", () => {
  const now = 1000, fighters = clashPair(), [fp, fc] = fighters;
  fc.swing = null; // (a guarding weapon is not swinging)
  fp.cut.spanMs = 150;
  const plain = clashMsg("S", 400), msg = { ...plain, guard: { pushMm: 21, openMs: 500 } };
  const out = Bout.clashed(fighters, msg, now, Bout.tag(fp));
  // the blocker, the push and the opening, along the blow's travel (unit),
  // timed from the meeting: the strike sent at 950, 400‰ of its 150 ms span
  assert.deepEqual(out.guard, { id: CLONE, pushMm: 21, openMs: 500, taken: 0, dir: [0, 0, -1], away: [0, 0, -1], at: 950 + 60 }); // (both on one spot: the blow's way on the floor)
  // halts, pauses and gives as without the tail
  const without = Bout.clashed(fighters, plain, now, Bout.tag(fp));
  assert.equal(without.guard, null);
  const drop = ({ guard: _g, ...r }) => r;
  assert.deepEqual(drop(out), drop(without));
  // a strike with no span known (the test key's): from now
  delete fp.cut.spanMs;
  assert.equal(Bout.clashed(fighters, msg, now, Bout.tag(fp)).guard.at, now);
  // and the strike line says its span
  const clone = cloneScene(), { f, env, now: t, weapon } = player(CASES[0], 0, clone);
  const line = Bout.strikeLine(f, env, t, weapon, 0, true);
  assert.equal(Number(line.line.split(" ")[7]), Math.round(line.spanMs), "the span the line sends");
});

// The clone of the recorded scene guarding with its sword at `aim` (fully
// risen): its angles, bones, target and solids.
function guardingClone(aim, weight = 1) {
  const clone = cloneScene(), holds = holdsOf(CLONE, "broadsword", ["right"]), row = ARMS.weapons.broadsword;
  const angles = Rig.zero(rig);
  Motion.angles(rig, standingPose(clone.root), angles);
  Clone.arm(rig, angles, holds, 1000, 0, row, 1);
  Attack.guard(rig, angles, row, "right", 1, aim, weight);
  Rig.clamp(rig, angles);
  const bones = Rig.matrices(rig, clone.root, angles), f = Bout.fighter(CLONE, PLAYER);
  const solids = Bout.solids(f, rig, bones, Bout.wielded(ARMS, holds, CLONE));
  return { clone, angles, bones, solids, row, target: () => Clone.target(clone.state, angles, clone.root) };
}
// The posed target `body` in strike line `line`, decoded as the server
// reads it (the root, the lift and the joints) and held to the limits.
function decodedTarget(line, body) {
  const w = line.split(" ");
  let i = w.findIndex((x, k) => x === "A" && Number(w[k - 1]) === body);
  assert.ok(i > 0, "a posed target");
  const n = (k) => Number(w[i + k]);
  const root = { pos: [n(1) / 1000, n(2) / 1000, n(3) / 1000], yaw: n(4) / 1000, lift: n(5) / 1000, pitch: n(6) / 1000, roll: n(7) / 1000 };
  const angles = Rig.zero(rig);
  i += 8;
  for (const [key, count] of Cut.JOINT_ORDER) for (let d = 0; d < count; d++, i++) if (angles[key] && d < angles[key].length) angles[key][d] = Number(w[i]) / 100;
  angles.lift = root.lift;
  return { root, angles: Rig.clamp(rig, angles) };
}

test("the_guard_pose_is_in_the_strike_line", () => {
  let n = 0;
  for (const aim of [{ level: -1, side: 0 }, { level: 0, side: 0.5 }, { level: 1, side: -1 }, { level: 0.5, side: 1 }]) {
    const g = guardingClone(aim);
    const { f, env, now, weapon } = player(CASES[0], 0, g.clone);
    const out = Bout.strikeLine(f, { ...env, target: (v) => (v.id === CLONE ? g.target() : null), foe: { body: g.clone.body, solids: g.solids, state: "C" } }, now, weapon, 0, true);
    if (!out) continue;
    n++;
    const d = decodedTarget(out.line, CLONE);
    const b = Attack.blade(rig, Rig.matrices(rig, d.root, d.angles), g.row, "right");
    const off = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    assert.ok(off(b.base, g.solids[0].base) < 0.003, `${JSON.stringify(aim)}: base ${off(b.base, g.solids[0].base)}`);
    assert.ok(off(b.tip, g.solids[0].tip) < 0.003, `${JSON.stringify(aim)}: tip ${off(b.tip, g.solids[0].tip)}`);
  }
  assert.ok(n >= 3, `${n} guards checked`);
});

test("a_blade_that_meets_only_the_guard_sends_a_strike", () => {
  // the middle guard: at some distances the player's light, frame by frame
  // (cutFrame's contact test), never touches the clone's body but meets its
  // guarding sword; the strike names the clone posed in its guard (the
  // server finds the meeting)
  const g = guardingClone({ level: 0, side: 0 });
  const found = [];
  for (let dist = 1.0; dist <= 2.2; dist += 0.01) { // (Task 5b: 1.3..1.8 by 0.05 before; the new middle guard stands further to its left)
    const { f, env, now, weapon } = player({ ...CASES[0], dist }, 0, g.clone);
    const samples = Attack.path(rig, f.root, f.angles, weapon, f.swing, 0, 24), reach = Cut.reach(weapon, VOXEL_MM, false);
    let body = false, guard = false;
    for (let k = 1; k < samples.length; k++) {
      if (Bout.firstTouch(samples[k - 1], samples[k], [g.clone.body], reach) >= 0) body = true;
      if (Bout.firstTouch(samples[k - 1], samples[k], [g.clone.body], reach, g.solids, weapon) >= 0) guard = true;
    }
    if (body || !guard) continue;
    const out = Bout.strikeLine(f, { ...env, target: (v) => (v.id === CLONE ? g.target() : null), foe: { body: g.clone.body, solids: g.solids, state: "C" } }, now, weapon, 0, true);
    assert.ok(out, `${dist}: sent`);
    assert.deepEqual(out.targets.map((t) => t.body), [CLONE]);
    assert.ok(!out.line.includes(" w "), "a guard is not swinging: no tail");
    found.push(+dist.toFixed(2));
  }
  console.log(`# only the guard is met at ${found.join(", ")} m`);
  assert.ok(found.length >= 3, `only the guard is met at ${found.join(", ")} m`);
});

// --- the parry (3B-3 Task 2) ---

const parryMsg = (atPm = 400) => ({ ...clashMsg("S", atPm), dir: [-835, -533, -136], guard: { pushMm: 0, openMs: 0 }, parry: { backMm: 700, openMs: 960 } });

test("a_parry_knocks_the_attacker_back_from_the_parrier", () => {
  const now = 1000, fighters = clashPair(), [fp, fc] = fighters;
  fc.swing = null; // (the parrying weapon is guarding, not swinging)
  fp.cut.spanMs = 150;
  fp.position = [0, 0, -1.2];
  fc.position = [0.3, 0, 0];
  const out = Bout.clashed(fighters, parryMsg(), now, Bout.tag(fp));
  // the attacker, pushed along the floor from the parrier to it, timed from
  // the meeting (sent at 950, 400‰ of its 150 ms span), as the guard's
  assert.deepEqual(out.parry, { id: PLAYER, backMm: 700, openMs: 960, away: unitAway(fc.position, fp.position), at: 950 + 60 });
  assert.equal(out.parry.at, out.guard.at);
  // the guard tail is kept, with nothing in it
  assert.equal(out.guard.id, CLONE);
  assert.equal(out.guard.pushMm, 0);
  assert.equal(out.guard.openMs, 0);
  // on one spot (or no place known): the blow's travel reversed, on the floor
  const h = Math.hypot(-835, -136);
  for (const [a, b] of [[[1, 0, 1], [1, 0, 1]], [null, null]]) {
    fp.position = a;
    fc.position = b;
    const away = Bout.clashed(fighters, parryMsg(), now, Bout.tag(fp)).parry.away;
    assert.ok(Math.abs(away[0] - 835 / h) < 1e-9 && away[1] === 0 && Math.abs(away[2] - 136 / h) < 1e-9, `${away}`);
  }
});

test("a_parry_halts_the_attacker_and_gives_the_defender_nothing", () => {
  const now = 1000, fighters = clashPair(), [fp, fc] = fighters, msg = parryMsg(500);
  fc.swing = null;
  const out = Bout.clashed(fighters, msg, now, Bout.tag(fp));
  assert.deepEqual(out.halts, [PLAYER]);
  assert.deepEqual(out.pauses, [PLAYER]);
  assert.deepEqual(out.gives, [], "the parrying weapon does not give");
  Bout.showClash(fighters, msg, now, 60, Bout.tag(fp));
  assert.equal(fp.swing.stoppedAt, Cut.stopAt(0, 500, 0.25, 1));
  assert.deepEqual(fp.swing.pause, { from: now, until: now + 60 });
  assert.equal(fc.give, null);
  assert.equal(fp.give, null);
  assert.equal(Bout.weaponState(fp, now), "C");
});

test("a_clash_without_a_parry_answers_as_before", () => {
  const now = 1000, fighters = clashPair(), [fp, fc] = fighters;
  fc.swing = null;
  fp.cut.spanMs = 150;
  for (const msg of [clashMsg("S", 400), { ...clashMsg("S", 400), guard: { pushMm: 21, openMs: 500 } }, clashMsg("T"), clashMsg("B")]) {
    const out = Bout.clashed(fighters, msg, now, Bout.tag(fp));
    assert.equal(out.parry, null);
    assert.deepEqual(Object.keys(out), ["halts", "pauses", "gives", "at", "guard", "parry"]);
  }
  const out = Bout.clashed(fighters, clashMsg("S", 400), now, Bout.tag(fp));
  assert.deepEqual(out.gives.map((g) => g.id), [CLONE], "an S still gives the defender a little");
});

// --- wind in the fight (3C Task 7) ---

test("a_winded_attacker_is_in_the_line", () => {
  // env.winds(id): the body's claim (Wind.claim: null fresh); a fresh pair
  // writes the recorded line, a winded one adds the wind tail
  const clone = cloneScene();
  for (const c of CASES.slice(0, 3)) {
    const key = `${c.name}|0`, { f, env, now, weapon } = player(c, 0, clone);
    const fresh = Bout.strikeLine(f, { ...env, winds: () => null }, now, weapon, 0, true);
    assert.equal(fresh.line, recorded[key], key);
    const tired = Bout.strikeLine(f, { ...env, winds: (id) => (id === PLAYER ? 300 : null) }, now, weapon, 0, true);
    assert.equal(tired.line, `${recorded[key]} b 300 1 ${CLONE} 1000`, key);
    const both = Bout.strikeLine(f, { ...env, winds: (id) => (id === PLAYER ? 0 : 420) }, now, weapon, 0, true);
    assert.equal(both.line, `${recorded[key]} b 0 1 ${CLONE} 420`, key);
    const target = Bout.strikeLine(f, { ...env, winds: (id) => (id === CLONE ? 10 : null) }, now, weapon, 0, true);
    assert.equal(target.line, `${recorded[key]} b 1000 1 ${CLONE} 10`, key);
  }
});

test("a_stopped_blow_reports_what_was_taken", () => {
  const now = 1000, fighters = clashPair(), [fp, fc] = fighters;
  fc.swing = null;
  fp.cut.spanMs = 150;
  const msg = { ...clashMsg("S", 400), guard: { pushMm: 13, openMs: 1050, taken: 501 } };
  const out = Bout.clashed(fighters, msg, now, Bout.tag(fp));
  assert.equal(out.guard.id, CLONE);
  assert.equal(out.guard.taken, 501);
  // a 3B frame (no taken): nothing taken
  const old = Bout.clashed(fighters, { ...clashMsg("S", 400), guard: { pushMm: 13, openMs: 0 } }, now, Bout.tag(fp));
  assert.equal(old.guard.taken, 0);
  // no guard, no guard
  assert.equal(Bout.clashed(fighters, clashMsg("S", 400), now, Bout.tag(fp)).guard, null);
});

test("a_parry_reports_what_was_taken", () => {
  const now = 1000, fighters = clashPair(), [fp, fc] = fighters;
  fc.swing = null;
  const msg = { ...parryMsg(), guard: { pushMm: 0, openMs: 0, taken: 97 } };
  const out = Bout.clashed(fighters, msg, now, Bout.tag(fp));
  assert.ok(out.parry);
  assert.deepEqual([out.guard.id, out.guard.pushMm, out.guard.openMs, out.guard.taken], [CLONE, 0, 0, 97]);
});

// --- the dash's duck (3C Task 3) ---

// A body (fixtures/clone.bin) as `id`, its feet at `pos` facing `yaw`, posed
// mid-dash along `travel` (body frame) dropped `drop` m (Motion.angles'
// crouch: the dash's drop rides the crouch layer), or standing with
// `travel` null; placed as main.js places it.
function dashingBody(id, pos, yaw, travel, drop) {
  const s = travel ? { ...standingPose({ pos, yaw }), boost: 1, speed: 12.5, stride: 1, travel, crouch: drop } : standingPose({ pos, yaw });
  const angles = Rig.clamp(rig, Motion.angles(rig, s, Rig.zero(rig)));
  const root = Motion.root(s, angles), bones = Rig.matrices(rig, root, angles);
  return { angles, root, bones, body: bodyOf(id, bones), target: () => Clone.target(null, angles, root, id) };
}
const DASH_WAYS = { forward: [0, 1], back: [0, -1], left: [1, 0], right: [-1, 0] };
const dashDepth = (travel) => Crouch.dashDepth(Crouch.DASH_DROP, travel);

test("the_dash_drop_is_in_the_strike_target", () => {
  // the clone of the recorded scene posed mid-dash, each way: the strike
  // line's target entry (lift and leg joints), decoded as the server reads
  // it and posed again, puts the head where it was drawn
  const head = rig.parts.findIndex((p) => p.id === "head");
  let n = 0;
  for (const [way, travel] of Object.entries(DASH_WAYS)) {
    const d = dashingBody(CLONE, Clone.HOME.slice(), 0, travel, dashDepth(travel));
    const standing = dashingBody(CLONE, Clone.HOME.slice(), 0, null, 0);
    assert.ok(standing.bones[16 * head + 13] - d.bones[16 * head + 13] > dashDepth(travel) - 0.01, `${way}: the drawn head is low`);
    let out = null;
    for (const u of [0, 0.1, 0.2, 0.3, 0.4, 0.5]) {
      const { f, env, now, weapon } = player(CASES[0], u, { body: d.body, target: d.target });
      out = Bout.strikeLine(f, env, now, weapon, u, u === 0);
      if (out) break;
    }
    assert.ok(out, `${way}: a strike line`);
    const back = decodedTarget(out.line, CLONE), again = Rig.matrices(rig, back.root, back.angles);
    const off = Math.hypot(...[12, 13, 14].map((k) => again[16 * head + k] - d.bones[16 * head + k]));
    assert.ok(off < 0.005, `${way}: the head ${(off * 1000).toFixed(2)} mm from the drawn one`);
    assert.ok(Math.abs(back.angles.lift - d.angles.lift) < 0.0011, `${way}: lift ${back.angles.lift} vs ${d.angles.lift}`);
    n++;
  }
  assert.equal(n, 4);
});

// A level sword slash at `height`: the blade (base 0.3 m, tip 1.5 m out
// from the attacker at the origin) swept across the front (−z) from its
// right to its left in 24 steps, judged by the game's contact test
// (Bout.firstTouch: Cut.nearby, then the voxels) against `body`.
function levelSlashMeets(body, height) {
  const reach = Cut.reach(ARMS.weapons.broadsword, VOXEL_MM, false), blade = [];
  for (let k = 0; k <= 24; k++) {
    const a = -Math.PI / 2 + Math.PI * k / 24, dir = [Math.sin(a), 0, -Math.cos(a)];
    blade.push({ base: [0.3 * dir[0], height, 0.3 * dir[2]], tip: [1.5 * dir[0], height, 1.5 * dir[2]] });
  }
  for (let k = 1; k < blade.length; k++) if (Bout.firstTouch(blade[k - 1], blade[k], [body], reach) >= 0) return true;
  return false;
}
// the middle of the standing body's head (its voxels' heights)
function headMiddle(b) {
  const head = rig.parts.findIndex((p) => p.id === "head"), w = Cut.place(b.body.rigid, b.bones);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < b.body.rigid.count; i++) if (b.body.rigid.bone[i] === head) { lo = Math.min(lo, w[3 * i + 1]); hi = Math.max(hi, w[3 * i + 1]); }
  return (lo + hi) / 2;
}

test("a_level_slash_at_head_height_passes_over_a_dashing_body", () => {
  // the body 1 m in front of the attacker, facing it (yaw π faces +z)
  const at = [0, 0, -1], standing = dashingBody(PLAYER, at, Math.PI, null, 0), h = headMiddle(standing);
  assert.ok(levelSlashMeets(standing.body, h), `standing, the slash at ${h.toFixed(3)} m meets the head`);
  const report = [];
  for (const [way, travel] of Object.entries(DASH_WAYS)) {
    // (the lean alone does not clear it: the drop does)
    assert.ok(levelSlashMeets(dashingBody(PLAYER, at, Math.PI, travel, 0).body, h), `${way}: leaning, not dropped, the slash meets it`);
    const low = dashingBody(PLAYER, at, Math.PI, travel, dashDepth(travel));
    assert.equal(levelSlashMeets(low.body, h), false, `${way}: mid-dash, the slash at ${h.toFixed(3)} m passes over (top ${low.body.top.toFixed(3)} m)`);
    report.push(`${way} top ${low.body.top.toFixed(3)} m`);
  }
  console.log(`# a level slash at ${h.toFixed(3)} m (standing top ${standing.body.top.toFixed(3)} m) passes over: ${report.join(", ")}`);
});

test("a_slash_at_the_shins_meets_a_dashing_body", () => {
  const at = [0, 0, -1];
  for (const height of [0.25, 0.35]) for (const [way, travel] of Object.entries(DASH_WAYS)) {
    const low = dashingBody(PLAYER, at, Math.PI, travel, dashDepth(travel));
    assert.ok(levelSlashMeets(low.body, height), `${way}: a slash at ${height} m meets the legs`);
  }
});

test("the_view_carries_wind", () => {
  const f = Bout.fighter(CLONE, PLAYER);
  const held = Weapons.swingFor(REAL, holdsOf(CLONE, "broadsword", ["right"]), CLONE, "light");
  const you = { pos: [0, 0, 2], posture: 0, caps: null, radius: Move.BODY_RADIUS, chest: 1.3, top: 1.8 };
  const v = Bout.view(f, true, { pos: [0, 0, 4], yaw: 0, posture: 0, caps: null, held, radius: Move.BODY_RADIUS, wind: 312.5, capacity: 600 }, you, [], rig);
  assert.equal(v.self.wind, 312.5);
  assert.equal(v.self.capacity, 600);
  // not told: full, a whole body's store
  const w = Bout.view(f, true, { pos: [0, 0, 4], yaw: 0, posture: 0, caps: null, held, radius: Move.BODY_RADIUS }, you, [], rig);
  assert.equal(w.self.wind, 1000);
  assert.equal(w.self.capacity, 1000);
});

// --- each hand holds its own item (3D-1 Task 5) ---

// holds of body `body`: [hand ("left" | "right"), item, weapon]
const holdsBy = (body, entries) => new Map(entries.map(([hand, item, weapon]) => [`${body}:${hand === "right" ? 1 : 0}`, { item, weapon }]));
const caseNamed = (name) => CASES.find((c) => c.name === name);

test("wielded_places_both_items", () => {
  const { bones } = armedClone(), f = Bout.fighter(CLONE, PLAYER);
  const holds = holdsBy(CLONE, [["right", 2, "broadsword"], ["left", 6, "dagger"]]);
  const held = Bout.wielded(REAL, holds, CLONE);
  assert.deepEqual(held.map((h) => [h.hand, h.grip, h.row === REAL.weapons[h.hand === "left" ? "dagger" : "broadsword"]]), [["left", 1, true], ["right", 1, true]]);
  const s = Bout.solids(f, rig, bones, held);
  assert.equal(s.length, 2);
  for (const [i, hand, weapon] of [[0, "left", "dagger"], [1, "right", "broadsword"]]) {
    const b = Attack.blade(rig, bones, REAL.weapons[weapon], hand);
    assert.ok(Math.hypot(...sub3(s[i].base, b.base)) <= 0.003, `${weapon} base`);
    assert.ok(Math.hypot(...sub3(s[i].tip, b.tip)) <= 0.003, `${weapon} tip`);
    assert.equal(s[i].hands, 1);
  }
  // two maces: one each, in its own hand
  const maces = Bout.wielded(REAL, holdsBy(CLONE, [["left", 3, "mace"], ["right", 4, "mace"]]), CLONE);
  assert.deepEqual(maces.map((h) => h.hand), ["left", "right"]);
  // a clash on the met solid sounds at the hand that holds it
  assert.equal(Bout.weaponHand(REAL, holds, CLONE, 0), "left");
  assert.equal(Bout.weaponHand(REAL, holds, CLONE, 1), "right");
  // no index (or one past the list): as before, the right's
  assert.equal(Bout.weaponHand(REAL, holds, CLONE), "right");
  assert.equal(Bout.weaponHand(REAL, holds, CLONE, 5), "right");
  assert.equal(Bout.weaponHand(REAL, holdsOf(CLONE, "broadsword", ["left"]), CLONE, 0), "left");
});

test("one_item_sends_no_hand", () => {
  // the recorded lines, told what the player holds: one item (or none) sends no hand
  const clone = cloneScene();
  for (const c of CASES) for (const u of US) {
    const key = `${c.name}|${u}`, { f, env, now, weapon } = player(c, u, clone);
    const holds = c.weapon ? holdsOf(PLAYER, c.weapon, c.hands) : new Map();
    const out = Bout.strikeLine(f, { ...env, holds }, now, weapon, u, u === 0);
    assert.equal(out.line, recorded[key], key);
  }
  // the gloves are one pair, not two items
  const c = caseNamed("fist-light"), { f, env, now, weapon } = player(c, 0, clone);
  const gloves = holdsBy(PLAYER, [["left", 8, "gloves"], ["right", 8, "gloves"]]);
  assert.equal(Bout.strikeLine(f, { ...env, holds: gloves }, now, weapon, 0, true).line, recorded["fist-light|0"]);
});

test("two_items_send_the_hand", () => {
  const clone = cloneScene();
  for (const u of US) {
    // the sword in the right, a dagger in the left: the sword's swing says the right
    const r = player(caseNamed("sword-light"), u, clone);
    const right = holdsBy(PLAYER, [["right", 7, "broadsword"], ["left", 6, "dagger"]]);
    assert.equal(Bout.strikeLine(r.f, { ...r.env, holds: right }, r.now, r.weapon, u, u === 0).line, `${recorded[`sword-light|${u}`]} h 1`);
    // the sword in the left, a dagger in the right: the left
    const l = player(caseNamed("sword-light-left"), u, clone);
    const left = holdsBy(PLAYER, [["left", 7, "broadsword"], ["right", 6, "dagger"]]);
    assert.equal(Bout.strikeLine(l.f, { ...l.env, holds: left }, l.now, l.weapon, u, u === 0).line, `${recorded[`sword-light-left|${u}`]} h 0`);
    // two of one kind are two items
    const maces = holdsBy(PLAYER, [["right", 7, "broadsword"], ["left", 3, "broadsword"]]);
    assert.equal(Bout.strikeLine(r.f, { ...r.env, holds: maces }, r.now, r.weapon, u, u === 0).line, `${recorded[`sword-light|${u}`]} h 1`);
  }
});

test("a_bare_punch_beside_a_sword_sends_the_hand", () => {
  const clone = cloneScene();
  for (const u of US) {
    const { f, env, now, weapon } = player(caseNamed("fist-light"), u, clone);
    const hand = f.swing.hand, other = hand === "left" ? "right" : "left";
    const beside = holdsBy(PLAYER, [[other, 7, "broadsword"]]);
    assert.equal(Bout.strikeLine(f, { ...env, holds: beside }, now, weapon, u, u === 0).line, `${recorded[`fist-light|${u}`]} h ${hand === "left" ? 0 : 1}`);
    // both hands empty: today's punch, no hand
    assert.equal(Bout.strikeLine(f, { ...env, holds: new Map() }, now, weapon, u, u === 0).line, recorded[`fist-light|${u}`]);
  }
});

test("a_bare_punch_beside_a_held_item_is_the_pressed_hands", () => {
  // (Task 6, ruling T3) a heavy punch from the left button with a sword in
  // the right: the left fist punches (not the heavy's right) and the line
  // names it, h 0; and the mirror, h 1. Both hands empty: today's.
  const clone = cloneScene(), T0 = 1000;
  for (const [button, held] of [["left", "right"], ["right", "left"]]) for (const kind of ["heavy", "light"]) {
    const holds = holdsBy(PLAYER, [[held, 7, "broadsword"]]);
    const h = Weapons.swingFor(ARMS, holds, PLAYER, kind, button);
    const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: 1e6 }, "fists", kind);
    const swing = Overhead.beginSwing(h, kind, variant, T0, null, { over: false, pitch: 0, feet: 0 }, rig, { left: true, right: true });
    assert.equal(swing.hand, button, `${kind} from the ${button} button`);
    Attack.release(swing, kind === "heavy" ? T0 + swing.windup + 450 : T0 + 1);
    const now = swing.t0 + swing.windup + (swing.holdMs || 0) + swing.active / 2;
    const root = { pos: [0, 0, Clone.HOME[2] - 0.6], yaw: Math.PI, pitch: 0, roll: 0, lift: 0 };
    const angles = Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
    Attack.carry(rig, angles, ARMS.weapons.broadsword, held, 1);
    Attack.apply(rig, angles, swing, now, h.row, button, 1);
    Rig.clamp(rig, angles);
    const f = Bout.fighter(PLAYER, CLONE);
    Object.assign(f, { swing, root, angles, position: root.pos.slice(), velocity: [0.3, 0, 1.0], paints: true });
    const env = { rig, bodies: [clone.body], target: (v) => (v.id === CLONE ? clone.target() : null), voxelMm: VOXEL_MM, thrustCos: Cut.THRUST_COS, pathSamples: PATH_SAMPLES, holds };
    const out = Bout.strikeLine(f, env, now, h.row, 0, true);
    assert.ok(out && out.line, `${kind} ${button}: a line`);
    assert.ok(out.line.endsWith(` h ${button === "left" ? 0 : 1}`), `${kind} ${button}: ${out.line.slice(-20)}`);
  }
});

test("the_hand_follows_the_wind_tail", () => {
  const clone = cloneScene(), { f, env, now, weapon } = player(caseNamed("sword-light"), 0, clone);
  const pair = holdsBy(PLAYER, [["right", 7, "broadsword"], ["left", 6, "dagger"]]);
  const tired = Bout.strikeLine(f, { ...env, holds: pair, winds: (id) => (id === PLAYER ? 300 : null) }, now, weapon, 0, true);
  assert.equal(tired.line, `${recorded["sword-light|0"]} b 300 1 ${CLONE} 1000 h 1`);
  assert.ok(/ b \d+ \d+( \d+ \d+)* h [01]$/.test(tired.line));
});

test("the_struck_bodys_swinging_hand_is_named_only_for_a_pair", () => {
  const f = Bout.fighter(CLONE, PLAYER);
  f.swing = { kind: "heavy", hand: "left", t0: 1000, windup: 100, held: false, holdMs: 500, chargeMs: 900, charge: 0.5, active: 200, recover: 300, stoppedAt: null };
  const pair = holdsBy(CLONE, [["left", 6, "dagger"], ["right", 2, "broadsword"]]);
  assert.deepEqual(Bout.weaponState(f, 1050, pair), { hand: "left", attack: "heavy", chargePm: 500 });
  // one item, a weapon in two hands, the gloves, or not told: as before
  for (const holds of [holdsOf(CLONE, "dagger", ["left"]), holdsOf(CLONE, "spear", ["left", "right"]), holdsBy(CLONE, [["left", 8, "gloves"], ["right", 8, "gloves"]]), new Map(), null, undefined]) {
    assert.deepEqual(Bout.weaponState(f, 1050, holds), { attack: "heavy", chargePm: 500 });
  }
  // carried is carried, pair or not
  assert.equal(Bout.weaponState(f, 5000, pair), "C");
  assert.equal(Bout.weaponState(null, 0, pair), "C");
  // and the line's weapons tail says which hand's item swings
  const clone = cloneScene(), { f: fp, env, now, weapon } = player({ ...CASES[0], dist: 4 }, 0, clone);
  const samples = Attack.path(rig, fp.root, fp.angles, weapon, fp.swing, 0, PATH_SAMPLES);
  const mid = (s) => [0, 1, 2].map((k) => (s.base[k] + s.tip[k]) / 2);
  const at = [0, 1, 2].map((k) => (mid(samples[5])[k] + mid(samples[6])[k]) / 2);
  const along = unit3(cross3(sub3(samples[5].tip, samples[5].base), sub3(mid(samples[6]), mid(samples[5]))));
  const solid = { base: add3(at, along, -0.3), tip: add3(at, along, 0.6), zones: [{ from: 0, to: 1, half: 0.002 }], hands: 1 };
  const sw = Bout.strikeLine(fp, { ...env, foe: { body: clone.body, solids: [solid], state: { hand: "left", attack: "heavy", chargePm: 250 } } }, now, weapon, 0, true);
  assert.ok(sw.line.endsWith(` w 1 ${CLONE} H 0 heavy 250`), sw.line.slice(-30));
  const one = Bout.strikeLine(fp, { ...env, foe: { body: clone.body, solids: [solid], state: { attack: "heavy", chargePm: 250 } } }, now, weapon, 0, true);
  assert.ok(one.line.endsWith(` w 1 ${CLONE} S heavy 250`), one.line.slice(-30));
});

// --- two hands in play (3D-1 Task 7) ---

test("a_blade_that_meets_only_the_off_hand_item_sends_a_strike", () => {
  // the clone holds its sword in the right and a dagger in the left; the
  // player's light 4 m away meets only the dagger (the left: solid 0) on
  // its path: the clone is named, and the met solid is the left hand's
  const clone = cloneScene(), { f, env, now, weapon } = player({ ...CASES[0], dist: 4 }, 0, clone);
  const holds = holdsBy(CLONE, [["right", 2, "broadsword"], ["left", 6, "dagger"]]);
  assert.deepEqual(Bout.wielded(REAL, holds, CLONE).map((w) => w.hand), ["left", "right"], "both items are solids");
  const samples = Attack.path(rig, f.root, f.angles, weapon, f.swing, 0, PATH_SAMPLES);
  const mid = (s) => [0, 1, 2].map((k) => (s.base[k] + s.tip[k]) / 2);
  const at = [0, 1, 2].map((k) => (mid(samples[5])[k] + mid(samples[6])[k]) / 2);
  const along = unit3(cross3(sub3(samples[5].tip, samples[5].base), sub3(mid(samples[6]), mid(samples[5]))));
  const dagger = { base: add3(at, along, -0.1), tip: add3(at, along, 0.18), zones: [{ from: 0, to: 1, half: 0.002 }], hands: 1 };
  const sword = { base: add3(dagger.base, [0, 5, 0]), tip: add3(dagger.tip, [0, 5, 0]), zones: [{ from: 0, to: 1, half: 0.002 }], hands: 1 };
  const solids = [dagger, sword];
  const out = Bout.strikeLine(f, { ...env, holds: new Map(), foe: { body: clone.body, solids, state: "C" } }, now, weapon, 0, true);
  assert.ok(out, "the strike is sent");
  assert.deepEqual(out.targets.map((t) => t.body), [CLONE]);
  // which item the sent path meets first: the left's dagger
  const met = Bout.metSolid(out.samples, solids, weapon);
  assert.equal(met, 0);
  assert.equal(Bout.weaponHand(REAL, holds, CLONE, met), "left");
  // the sword alone across the path: the right's
  assert.equal(Bout.metSolid(out.samples, [sword, dagger], weapon), 1);
  // nothing met: null
  assert.equal(Bout.metSolid(out.samples, [sword], weapon), null);
  assert.equal(Bout.metSolid(out.samples, [], weapon), null);
});

test("the_view_reads_reach_and_style_from_the_weapon_hand", () => {
  // told what is held (`me.holds`, `me.arms`), the view reads the weapon
  // hand's item: the right when it holds a weapon, else the left
  const f = Bout.fighter(CLONE, PLAYER), you = { pos: [0, 0, 2], posture: 0, caps: null, radius: Move.BODY_RADIUS, chest: 1.3, top: 1.8 };
  const me = (holds) => ({ pos: [0, 0, 4], yaw: 0, posture: 0, caps: null, holds, arms: REAL, radius: Move.BODY_RADIUS });
  const daggerReach = Bout.reach(REAL.weapons.dagger, Attack.style(REAL.weapons.dagger, 1), rig, 1, "right");
  const swordLeft = Bout.reach(REAL.weapons.broadsword, Attack.style(REAL.weapons.broadsword, 1), rig, 1, "left");
  // the dagger in the right, the sword in the left: the dagger's (left-first lookups would read the sword)
  const a = Bout.view(f, true, me(holdsBy(CLONE, [["right", 6, "dagger"], ["left", 2, "broadsword"]])), you, [], rig);
  assert.equal(a.self.hand, "right");
  assert.equal(a.self.reach, daggerReach);
  assert.equal(a.self.style, Attack.style(REAL.weapons.dagger, 1));
  assert.equal(a.self.armed, true);
  // the sword in the left alone: its own, in the left
  const b = Bout.view(f, true, me(holdsBy(CLONE, [["left", 2, "broadsword"]])), you, [], rig);
  assert.equal(b.self.hand, "left");
  assert.equal(b.self.reach, swordLeft);
  assert.equal(b.self.armed, true);
  // nothing held: the bare fist's, unarmed, the right
  const c = Bout.view(f, true, me(new Map()), you, [], rig);
  assert.equal(c.self.armed, false);
  assert.equal(c.self.hand, "right");
  assert.equal(c.self.style, "fists");
  // the take line names the empty hand it is given
  assert.equal(Bout.takeLine(f, 1004, null, [], "left"), "swap 2 floor 1004 0");
  assert.equal(Bout.takeLine(f, 1004, null, []), "swap 2 floor 1004");
});

test("the_gloves_punch_with_the_pressed_buttons_fist", () => {
  // (3D-1 call 12, Task 8 fix g) gloved, each button punches with its own
  // fist and moves that arm: Weapons.pressed narrows the grasp to the
  // pressed hand, Bout.begin swings that fist; light and heavy
  const holds = holdsBy(PLAYER, [["left", 8, "gloves"], ["right", 8, "gloves"]]), T0 = 1000;
  const part = (id) => rig.parts.findIndex((q) => q.id === id);
  const handAt = (bones, id) => [12, 13, 14].map((k) => bones[16 * part(id) + k]);
  const root = { pos: [0, 0, 0], yaw: Math.PI, pitch: 0, roll: 0, lift: 0 };
  for (const button of ["left", "right"]) for (const kind of ["light", "heavy"]) {
    const o = Weapons.pressed(REAL, holds, PLAYER, kind, button, { left: true, right: true });
    assert.ok(o, `${kind} ${button}`);
    assert.deepEqual(o.grasp, { left: button === "left", right: button === "right" });
    const f = Bout.fighter(PLAYER, CLONE);
    const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, "fists", kind);
    const swing = Bout.begin(f, o.held, kind, variant, T0, { chargeMs: 900, quicken: 0.25 }, { over: false, pitch: 0, feet: 0 }, rig, o.grasp);
    assert.ok(swing, `${kind} ${button}: a swing`);
    assert.equal(swing.hand, button, `${kind} from the ${button} button`);
    Attack.release(swing, T0 + 1);
    const now = swing.t0 + swing.windup + (swing.holdMs || 0) + swing.active / 2;
    const still = Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
    Attack.apply(rig, still, null, now, o.held.row, o.held.hand, o.held.grip);
    const punched = Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
    Attack.apply(rig, punched, swing, now, o.held.row, o.held.hand, o.held.grip);
    Rig.clamp(rig, still);
    Rig.clamp(rig, punched);
    const a = Rig.matrices(rig, root, still), b = Rig.matrices(rig, root, punched);
    const moved = (id) => Math.hypot(...handAt(a, id).map((x, i) => x - handAt(b, id)[i]));
    const other = button === "left" ? "right" : "left";
    assert.ok(moved(`${button}-hand`) > moved(`${other}-hand`) + 0.05, `${kind} ${button}: pressed ${moved(`${button}-hand`).toFixed(3)} other ${moved(`${other}-hand`).toFixed(3)}`);
  }
  // a hand that cannot grasp: that button does nothing
  const lame = Weapons.pressed(REAL, holds, PLAYER, "light", "left", { left: false, right: true });
  assert.equal(Bout.begin(Bout.fighter(PLAYER, CLONE), lame.held, "light", "straight", T0, { chargeMs: 900, quicken: 0.25 }, { over: false, pitch: 0, feet: 0 }, rig, lame.grasp), null);
});

test("a_parried_swings_hand_is_its_own_for_a_pair_without_the_cut", () => {
  // (Task 8 fix h) Bout.parriedHand: of two items, or a one-arm punch, the
  // hand the swing was made in; else the weapon hand, as before
  const pair = holdsBy(CLONE, [["left", 6, "dagger"], ["right", 2, "broadsword"]]);
  assert.equal(Bout.parriedHand(ARMS, pair, CLONE, { hand: "left" }), "left");
  assert.equal(Bout.parriedHand(ARMS, pair, CLONE, { hand: "right" }), "right");
  const one = holdsBy(CLONE, [["left", 6, "dagger"]]);
  assert.equal(Bout.parriedHand(ARMS, one, CLONE, { hand: "right", oneArm: true }), "right");
  assert.equal(Bout.parriedHand(ARMS, one, CLONE, { hand: "right" }), "left");
  assert.equal(Bout.parriedHand(ARMS, one, CLONE, null), "left");
  assert.equal(Bout.parriedHand(ARMS, pair, CLONE, null), Bout.weaponHand(ARMS, pair, CLONE));
});

// --- a swinging weapon's travel on the strike line (3D-2 Task 6, call 7) ---

const solidAt = (base, tip) => ({ base, tip, zones: [], hands: 1 });

test("travel_is_the_ends_velocity_in_mm_a_second", () => {
  // the base 10 mm along x, the tip 20 mm up and 5 mm back, in 10 ms
  const before = solidAt([0, 1, 0], [1, 1, 0]), after = solidAt([0.01, 1, 0], [1, 1.02, -0.005]);
  assert.deepEqual(Bout.travel(before, after, 10), { base: [1000, 0, 0], tip: [0, 2000, -500] });
  // whole mm/s, rounded
  assert.deepEqual(Bout.travel(solidAt([0, 0, 0], [0, 0, 0]), solidAt([0.0000126, 0, 0], [0, -0.0000126, 0]), 1), { base: [13, 0, 0], tip: [0, -13, 0] });
  // each held to ±60 000 (a pose that jumps is not a swing that fast)
  assert.deepEqual(Bout.travel(solidAt([0, 0, 0], [0, 0, 0]), solidAt([1, -1, 0.5], [0, 0, 0]), 10), { base: [60000, -60000, 50000], tip: [0, 0, 0] });
  // no time, or a solid missing: none
  for (const dt of [0, -16, NaN, undefined]) assert.equal(Bout.travel(before, after, dt), null, String(dt));
  assert.equal(Bout.travel(null, after, 16), null);
  assert.equal(Bout.travel(before, undefined, 16), null);
});

test("no_travel_after_a_pause_or_from_a_position_that_is_not_finite", () => {
  // (3D-2 Task 9, parked from Task 6's code pass) a gap over MAX_GAP_MS
  // (a pause, a tab switch) would give a stale pose's velocity for one
  // frame; a position that is not finite would make Cut.request throw
  assert.equal(Bout.MAX_GAP_MS, 100);
  const before = solidAt([0, 1, 0], [1, 1, 0]), after = solidAt([0.01, 1, 0], [1, 1.02, -0.005]);
  assert.deepEqual(Bout.travel(before, after, 100), { base: [100, 0, 0], tip: [0, 200, -50] }, "100 ms: still a travel");
  for (const dt of [100.5, 101, 250, 5000, Infinity]) assert.equal(Bout.travel(before, after, dt), null, String(dt));
  for (const bad of [NaN, Infinity, -Infinity, undefined]) {
    for (const [end, k] of [["base", 0], ["base", 2], ["tip", 1]]) {
      const b = solidAt(before.base.slice(), before.tip.slice()), a = solidAt(after.base.slice(), after.tip.slice());
      a[end][k] = bad;
      assert.equal(Bout.travel(before, a, 16), null, `after ${end}[${k}] ${bad}`);
      b[end][k] = bad;
      assert.equal(Bout.travel(b, after, 16), null, `before ${end}[${k}] ${bad}`);
    }
  }
  // through the tracker: a frame after a pause has no travel, the next does
  const tr = Bout.tracker();
  Bout.track(tr, [before], 1000);
  assert.deepEqual(Bout.track(tr, [after], 1500), [null], "500 ms later: none");
  assert.deepEqual(Bout.track(tr, [solidAt([0.026, 1, 0], [1, 1.02, -0.005])], 1516), [{ base: [1000, 0, 0], tip: [0, 0, 0] }]);
  // an active swing with no travel is written S (or H for a pair) as today
  const f = Bout.fighter(CLONE, PLAYER);
  f.swing = travelSwing();
  const state = Bout.weaponState(f, 1700, undefined, Bout.travel(before, after, 400));
  assert.deepEqual(state, { attack: "heavy", chargePm: 500 });
  const targets = [{ body: CLONE, pose: { pos: [0, 0, 0], yaw: 0, angles: {} } }];
  const line = Cut.request(PLAYER, "broadsword", "light", "straight", 0, 0, 100, [{ base: [0, 0, 0], tip: [1, 0, 0] }, { base: [0, 0, 0], tip: [0, 0, 1] }], targets, [{ body: CLONE, state }]);
  assert.ok(line.endsWith(` w 1 ${CLONE} S heavy 500`), line.slice(-40));
});

test("the_tracker_gives_no_travel_on_its_first_frame", () => {
  const tr = Bout.tracker();
  const a = [solidAt([0, 1, 0], [1, 1, 0]), solidAt([0, 1, 1], [0, 2, 1])];
  const b = [solidAt([0.016, 1, 0], [1, 1, 0]), solidAt([0, 1, 1], [0, 2, 1.032])];
  assert.deepEqual(Bout.track(tr, a, 1000), [null, null], "first frame: nothing to compare with");
  assert.deepEqual(Bout.track(tr, b, 1016), [{ base: [1000, 0, 0], tip: [0, 0, 0] }, { base: [0, 0, 0], tip: [0, 0, 2000] }]);
  // asked again in the same frame: the same answer, nothing moved on
  assert.deepEqual(Bout.track(tr, b, 1016), [{ base: [1000, 0, 0], tip: [0, 0, 0] }, { base: [0, 0, 0], tip: [0, 0, 2000] }]);
  // standing still
  assert.deepEqual(Bout.track(tr, b, 1032), [{ base: [0, 0, 0], tip: [0, 0, 0] }, { base: [0, 0, 0], tip: [0, 0, 0] }]);
  // what is held changed (another count of solids): no travel this frame
  assert.deepEqual(Bout.track(tr, [b[0]], 1048), [null]);
  assert.deepEqual(Bout.track(tr, [solidAt([0.032, 1, 0], [1, 1, 0])], 1064), [{ base: [1000, 0, 0], tip: [0, 0, 0] }]);
  // not posed (no solids), then posed again: nothing to compare with
  assert.deepEqual(Bout.track(tr, [], 1080), []);
  assert.deepEqual(Bout.track(tr, b, 1096), [null, null]);
});

// A swing (windup 100 from 1000, held to 1600 at half a charge, active 200, recover 300).
const travelSwing = (more = {}) => ({ kind: "heavy", attack: "heavy", hand: "right", grip: 1, t0: 1000, windup: 100, held: false, holdMs: 500, chargeMs: 900, charge: 0.5, active: 200, recover: 300, stoppedAt: null, ...more });
const TRAVEL = { base: [-3650, -420, 1210], tip: [-9810, -2140, 3320] };

test("an_active_swing_sends_its_travel_and_its_hand", () => {
  const f = Bout.fighter(CLONE, PLAYER);
  f.swing = travelSwing();
  // one item: its hand is named all the same
  assert.deepEqual(Bout.weaponState(f, 1700, undefined, TRAVEL), { hand: "right", attack: "heavy", chargePm: 500, travel: TRAVEL });
  f.swing = travelSwing({ hand: "left", attack: "light-1h", kind: "light" });
  assert.deepEqual(Bout.weaponState(f, 1700, holdsBy(CLONE, [["left", 4, "spear"]]), TRAVEL), { hand: "left", attack: "light-1h", chargePm: 500, travel: TRAVEL });
  // a pair: the swinging one's hand
  assert.deepEqual(Bout.weaponState(f, 1700, holdsBy(CLONE, [["left", 6, "dagger"], ["right", 2, "broadsword"]]), TRAVEL), { hand: "left", attack: "light-1h", chargePm: 500, travel: TRAVEL });
  // a weapon in two hands: the right
  f.swing = travelSwing({ hand: "left", grip: 2, attack: "heavy-2h" });
  assert.deepEqual(Bout.weaponState(f, 1700, holdsBy(CLONE, [["left", 4, "spear"], ["right", 4, "spear"]]), TRAVEL), { hand: "right", attack: "heavy-2h", chargePm: 500, travel: TRAVEL });
  // and the line's tail carries it as a V entry
  const targets = [{ body: CLONE, pose: { pos: [0, 0, 0], yaw: 0, angles: {} } }];
  const line = Cut.request(PLAYER, "broadsword", "light", "straight", 0, 0, 100, [{ base: [0, 0, 0], tip: [1, 0, 0] }, { base: [0, 0, 0], tip: [0, 0, 1] }], targets,
    [{ body: CLONE, state: Bout.weaponState(f, 1700, undefined, TRAVEL) }]);
  assert.ok(line.endsWith(` w 1 ${CLONE} V 1 heavy-2h 500 -3650 -420 1210 -9810 -2140 3320`), line.slice(-60));
});

test("a_swing_in_its_windup_or_hold_sends_no_travel", () => {
  const f = Bout.fighter(CLONE, PLAYER);
  f.swing = travelSwing({ attack: "heavy-2h" });
  const pair = holdsBy(CLONE, [["left", 6, "dagger"], ["right", 2, "broadsword"]]);
  assert.deepEqual(Bout.weaponState(f, 1050, undefined, TRAVEL), { attack: "heavy-2h", chargePm: 500 }, "windup");
  assert.deepEqual(Bout.weaponState(f, 1300, undefined, TRAVEL), { attack: "heavy-2h", chargePm: 500 }, "hold");
  assert.deepEqual(Bout.weaponState(f, 1050, pair, TRAVEL), { hand: "right", attack: "heavy-2h", chargePm: 500 }, "windup, a pair");
  assert.deepEqual(Bout.weaponState(f, 1300, pair, TRAVEL), { hand: "right", attack: "heavy-2h", chargePm: 500 }, "hold, a pair");
  // a button still held: its hold, whatever the travel
  f.swing = travelSwing({ held: true, chargeMs: 1000 });
  assert.deepEqual(Bout.weaponState(f, 1350, undefined, TRAVEL), { attack: "heavy", chargePm: 250 });
  // the active stage with no travel known (the first frame posed): as before
  f.swing = travelSwing();
  for (const travel of [undefined, null]) assert.deepEqual(Bout.weaponState(f, 1700, undefined, travel), { attack: "heavy", chargePm: 500 });
});

test("a_stopped_or_recovering_swing_is_carried_as_before", () => {
  const f = Bout.fighter(CLONE, PLAYER);
  f.swing = travelSwing({ stoppedAt: 0.3 });
  assert.equal(Bout.weaponState(f, 1700, undefined, TRAVEL), "C", "stopped (ruling R2)");
  f.swing = travelSwing();
  assert.equal(Bout.weaponState(f, 1850, undefined, TRAVEL), "C", "recovering");
  assert.equal(Bout.weaponState(f, 5000, undefined, TRAVEL), "C", "done");
  f.swing = null;
  assert.equal(Bout.weaponState(f, 1700, undefined, TRAVEL), "C", "no swing");
  assert.equal(Bout.weaponState(null, 1700, undefined, TRAVEL), "C");
});

test("without_travel_the_state_is_as_before", () => {
  // today's values (7aeb0c0), literally
  const f = Bout.fighter(CLONE, PLAYER);
  f.swing = { kind: "heavy", attack: "heavy-2h", t0: 1000, windup: 100, held: false, holdMs: 500, chargeMs: 900, charge: 0.5, active: 200, recover: 300, stoppedAt: null };
  assert.deepEqual(Bout.weaponState(f, 1050), { attack: "heavy-2h", chargePm: 500 }, "windup");
  assert.deepEqual(Bout.weaponState(f, 1300), { attack: "heavy-2h", chargePm: 500 }, "hold");
  assert.deepEqual(Bout.weaponState(f, 1700), { attack: "heavy-2h", chargePm: 500 }, "active");
  assert.equal(Bout.weaponState(f, 1850), "C", "recovering");
  f.swing = { kind: "heavy", hand: "left", t0: 1000, windup: 100, held: false, holdMs: 500, chargeMs: 900, charge: 0.5, active: 200, recover: 300, stoppedAt: null };
  const pair = holdsBy(CLONE, [["left", 6, "dagger"], ["right", 2, "broadsword"]]);
  assert.deepEqual(Bout.weaponState(f, 1050, pair), { hand: "left", attack: "heavy", chargePm: 500 }, "a pair, windup");
  assert.deepEqual(Bout.weaponState(f, 1700, pair), { hand: "left", attack: "heavy", chargePm: 500 }, "a pair, active");
});

test("the_swinging_items_travel_is_its_solids", () => {
  // Bout.swingTravel: of the travels Bout.track gave for Bout.wielded's
  // solids, the swinging item's (its hand's; one in two hands, that one)
  const t = (n) => ({ base: [n, 0, 0], tip: [0, n, 0] });
  const pair = holdsBy(CLONE, [["left", 6, "dagger"], ["right", 2, "broadsword"]]);
  assert.deepEqual(Bout.swingTravel(REAL, pair, { id: CLONE, swing: { hand: "left", grip: 1 } }, [t(1), t(2)]), t(1));
  assert.deepEqual(Bout.swingTravel(REAL, pair, { id: CLONE, swing: { hand: "right", grip: 1 } }, [t(1), t(2)]), t(2));
  const both = holdsBy(CLONE, [["left", 4, "spear"], ["right", 4, "spear"]]);
  assert.deepEqual(Bout.swingTravel(REAL, both, { id: CLONE, swing: { hand: "left", grip: 2 } }, [t(3)]), t(3));
  const gloves = holdsBy(CLONE, [["left", 9, "gloves"], ["right", 9, "gloves"]]);
  assert.deepEqual(Bout.swingTravel(REAL, gloves, { id: CLONE, swing: { hand: "left", grip: 1 } }, [t(4), t(5)]), t(4));
  // a bare punch, no swing, no travels, a travel not known: none
  assert.equal(Bout.swingTravel(REAL, holdsBy(CLONE, [["left", 6, "dagger"]]), { id: CLONE, swing: { hand: "right", grip: 1 } }, [t(1)]), null);
  assert.equal(Bout.swingTravel(REAL, pair, { id: CLONE, swing: null }, [t(1), t(2)]), null);
  assert.equal(Bout.swingTravel(REAL, pair, { id: CLONE, swing: { hand: "left", grip: 1 } }, undefined), null);
  assert.equal(Bout.swingTravel(REAL, pair, { id: CLONE, swing: { hand: "left", grip: 1 } }, [null, t(2)]), null);
});

// --- a shield's plate in the contact test (stage 3D-3, Task 7) ---

// A plate solid as Bout.solids gives one, laid out by hand: the outline
// `outline` (mm, [across, along]) in the plane through `o` spanned by unit
// `e` (across) and `g` (along), half thickness `half` (m).
function plateSolid(outline, o, e, g, half) {
  const at = (q) => [0, 1, 2].map((k) => o[k] + (e[k] * q[0] + g[k] * q[1]) / 1000);
  const along = outline.map((q) => q[1]), lo = Math.min(...along), hi = Math.max(...along);
  return { base: at([0, lo]), tip: at([0, hi]), zones: [{ from: 0, to: 1, half }], hands: 1, plate: { corners: outline.map(at), half } };
}
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const SQUARE = [[-200, -200], [200, -200], [200, 200], [-200, 200]];
const KITE = TOOL_ARMS.weapons["kite-shield"].plate.outline, ROUND = TOOL_ARMS.weapons["round-shield"].plate.outline;
const T_SWORD = TOOL_ARMS.weapons.broadsword; // (half thickness 2 mm)
// the plate in a turned plane, off the origin
const PO = [0.3, 1.1, -0.4], PE = unit3([1, 0, 0.5]), PG = unit3(cross3([0, 0.2, 1], PE).map((v) => -v));
const PN = cross3(PE, PG);
const off = (p, n, k) => add3(p, n, k);

test("a_blade_through_the_face_meets_the_plate", () => {
  for (const [outline, half] of [[ROUND, 0.007], [KITE, 0.005], [SQUARE, 0.007]]) {
    const s = plateSolid(outline, PO, PE, PG, half);
    // a blade across the plate (along its across), swept through it from in front
    const at = (k) => ({ base: off(off(PO, PE, -0.1), PN, k), tip: off(off(PO, PE, 0.1), PN, k) });
    const m = Bout.weaponTouch(at(0.3), at(-0.3), [s], T_SWORD);
    assert.ok(m, "met");
    assert.equal(m.solid, 0);
    assert.equal(m.along, 0, "along is 0 on a plate");
    // where it first touches: its own and the plate's half thickness off the face
    const want = (0.3 - (half + 0.002)) / 0.6;
    assert.ok(Math.abs(m.u - want) < 0.02, `${m.u} / ${want}`);
    // a point driven straight into the face, and a blade lying in it
    assert.ok(Bout.weaponTouch(null, { base: off(PO, PN, 0.5), tip: off(PO, PN, 0.004) }, [s], T_SWORD), "a point near the face");
    assert.ok(Bout.weaponTouch(null, { base: off(PO, PG, -0.1), tip: off(PO, PG, 0.1) }, [s], T_SWORD), "lying in it");
    assert.equal(Bout.weaponTouch(null, { base: off(PO, PN, 0.5), tip: off(PO, PN, 0.02) }, [s], T_SWORD), null, "short of it");
  }
});

test("a_blade_past_the_rim_misses_it", () => {
  // a blade driven through the plate's plane 10 mm outside the rim misses;
  // 10 mm inside it meets (the two half thicknesses are 9 mm and 7 mm)
  for (const [outline, half] of [[ROUND, 0.007], [KITE, 0.005]]) {
    const s = plateSolid(outline, PO, PE, PG, half);
    for (let i = 0; i < outline.length; i++) {
      const p = outline[i], q = outline[(i + 1) % outline.length];
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const out = [(q[1] - p[1]) / len, -(q[0] - p[0]) / len]; // (counter-clockwise: the outward normal)
      const point = (k) => { const a = mid[0] + out[0] * k, l = mid[1] + out[1] * k; return [0, 1, 2].map((r) => PO[r] + (PE[r] * a + PG[r] * l) / 1000); };
      const through = (k) => ({ base: off(point(k), PN, -0.3), tip: off(point(k), PN, 0.3) });
      assert.equal(Bout.weaponTouch(null, through(10), [s], T_SWORD), null, `edge ${i}: 10 mm outside`);
      assert.ok(Bout.weaponTouch(null, through(-10), [s], T_SWORD), `edge ${i}: 10 mm inside`);
      // and swept past it outside, edge on
      const by = (k) => ({ base: off(point(10), PN, k), tip: off(point(60), PN, k) });
      assert.equal(Bout.weaponTouch(by(0.3), by(-0.3), [s], T_SWORD), null, `edge ${i}: swept past`);
    }
  }
});

test("a_blade_from_behind_meets_the_back_of_the_plate", () => {
  const s = plateSolid(ROUND, PO, PE, PG, 0.007);
  const at = (k) => ({ base: off(off(PO, PE, -0.1), PN, k), tip: off(off(PO, PE, 0.1), PN, k) });
  const m = Bout.weaponTouch(at(-0.3), at(0.3), [s], T_SWORD);
  assert.ok(m && m.along === 0, "met from behind");
  assert.ok(Math.abs(m.u - (0.3 - 0.009) / 0.6) < 0.02, `${m.u}`);
  // a blade already touching it is met where it is (as a path's first
  // sample is: Bout.firstTouch, pathMeets), from either side
  for (const k of [0.001, -0.001, 0.008, -0.008]) assert.deepEqual(Bout.weaponTouch(null, at(k), [s], T_SWORD), { u: 1, along: 0, solid: 0 }, `${k}`);
  // and a path from touching it on through meets at its first fine step
  const through = Bout.weaponTouch(at(0.008), at(-0.3), [s], T_SWORD);
  assert.ok(through && through.u === 1 / Math.ceil(0.308 / 0.009), JSON.stringify(through));
});

test("the_browsers_plate_is_never_larger_than_its_outline", () => {
  // 2000 random blades near the kite: one met is within the two half
  // thicknesses of the plate (measured apart from bout.js, finely along the
  // blade), and one that near is met
  const half = 0.005, inflate = half + 0.002, s = plateSolid(KITE, PO, PE, PG, half);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const local = (p) => { const d = sub3(p, PO); return [dot3(d, PE) * 1000, dot3(d, PG) * 1000, dot3(d, PN)]; };
  const inside = (a, l) => KITE.every((p, i) => { const q = KITE[(i + 1) % KITE.length]; return (q[0] - p[0]) * (l - p[1]) - (q[1] - p[1]) * (a - p[0]) >= 0; });
  const toEdge = (a, l) => Math.min(...KITE.map((p, i) => {
    const q = KITE[(i + 1) % KITE.length], dx = q[0] - p[0], dy = q[1] - p[1];
    const t = Math.max(0, Math.min(1, ((a - p[0]) * dx + (l - p[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(a - p[0] - t * dx, l - p[1] - t * dy) / 1000;
  }));
  const pointGap = (p) => { const [a, l, h] = local(p); return inside(a, l) ? Math.abs(h) : Math.hypot(toEdge(a, l), h); };
  let met = 0, missed = 0;
  for (let i = 0; i < 2000; i++) {
    // (a point near the plate, a way, a length; the blade through that point)
    const c = add3(add3(add3(PO, PE, (rnd() - 0.5) * 0.8), PG, (rnd() - 0.6) * 1.4), PN, (rnd() - 0.5) * 0.1);
    const d = unit3([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]), len = 0.05 + rnd() * 0.5, from = add3(c, d, -rnd() * len);
    const blade = { base: from, tip: add3(from, d, len) };
    let least = Infinity;
    for (let j = 0; j <= 1000; j++) least = Math.min(least, pointGap(add3(from, d, (len * j) / 1000)));
    const step = len / 1000;
    const m = Bout.weaponTouch(null, blade, [s], T_SWORD);
    if (m) { met++; assert.ok(least <= inflate + step + 1e-9, `blade ${i}: met at ${least.toFixed(4)} m`); }
    else { missed++; assert.ok(least > inflate - 1e-9, `blade ${i}: missed at ${least.toFixed(4)} m`); }
  }
  assert.ok(met > 100 && missed > 100, `${met} met, ${missed} missed`);
});

test("the_clones_hanging_shield_is_a_solid", () => {
  const holds = holdsBy(CLONE, [["left", 8, "round-shield"], ["right", 2, "broadsword"]]);
  const held = Bout.wielded(TOOL_ARMS, holds, CLONE);
  assert.deepEqual(held.map((h) => [h.hand, h.grip, h.row]), [["left", 1, TOOL_ARMS.weapons["round-shield"]], ["right", 1, TOOL_ARMS.weapons.broadsword]]);
  const a = Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
  Attack.carry(rig, a, TOOL_ARMS.weapons.broadsword, "right", 1, true);
  Attack.carry(rig, a, TOOL_ARMS.weapons["round-shield"], "left", 1, true);
  const at = { pos: [0, 0, 4], yaw: 0 }, bones = Rig.matrices(rig, at, Rig.clamp(rig, a)), f = Bout.fighter(CLONE, PLAYER);
  const s = Bout.solids(f, rig, bones, held);
  assert.equal(s.length, 2);
  assert.deepEqual(s[0].plate, Attack.plate(rig, bones, TOOL_ARMS.weapons["round-shield"], "left"));
  assert.ok(s[0].plate.corners.length === 16 && s[0].plate.half === 0.007);
  assert.equal(s[1].plate, undefined, "the sword has none");
  const b = Attack.blade(rig, bones, TOOL_ARMS.weapons["round-shield"], "left");
  assert.deepEqual([s[0].base, s[0].tip], [b.base, b.tip]);
  // a blade swept through the hanging shield's face meets it, and is met as the shield
  const c = s[0].plate.corners, mid = [0, 1, 2].map((k) => c.reduce((x, p) => x + p[k], 0) / c.length);
  const n = unit3(cross3(sub3(c[4], c[0]), sub3(c[8], c[4])));
  const across = unit3(sub3(c[0], c[8]));
  const at2 = (k) => ({ base: add3(add3(mid, across, -0.05), n, k), tip: add3(add3(mid, across, 0.05), n, k) });
  const m = Bout.weaponTouch(at2(0.3), at2(-0.3), s, T_SWORD);
  assert.ok(m && m.solid === 0 && m.along === 0, JSON.stringify(m));
  assert.equal(Bout.weaponHand(TOOL_ARMS, holds, CLONE, m.solid), "left");
});

// stage 3D-3: an edge a wooden shield stopped bites in (the clash frame's
// `bite`): the attacker's halted swing stays where it stopped that much
// longer before its recovery, so no new swing begins that the server
// would refuse `clashed`
test("a_bitten_swing_recovers_that_much_longer", () => {
  const now = 1000, fighters = clashPair(), [fp, fc] = fighters;
  const msg = { ...clashMsg("S", 500), bite: 180 };
  const out = Bout.clashed(fighters, msg, now);
  assert.deepEqual(out.bite, { id: PLAYER, ms: 180 });
  Bout.showClash(fighters, msg, now, 60);
  assert.equal(fp.swing.stoppedAt, Cut.stopAt(0, 500, 0.25, 1));
  assert.deepEqual(fp.swing.pause, { from: now, until: now + 60 + 180 }, "held where it stopped 180 ms longer");
  assert.deepEqual(fc.swing.pause, { from: now, until: now + 60 }, "the defender's pause as before");
  // without a bite, as before
  const [bp, bc] = clashPair();
  const plain = Bout.clashed([bp, bc], clashMsg("S", 500), now);
  assert.equal("bite" in plain, false, "no key without one");
  Bout.showClash([bp, bc], clashMsg("S", 500), now, 60);
  assert.deepEqual(bp.swing.pause, { from: now, until: now + 60 });
  // a bite of 0 is none
  const [zp, zc] = clashPair();
  Bout.showClash([zp, zc], { ...clashMsg("S", 500), bite: 0 }, now, 60);
  assert.deepEqual(zp.swing.pause, { from: now, until: now + 60 });
});

// --- the clone's shield (stage 3D-3, Task 9) ---

const SHIELD_YOU = { pos: [0, 0, 2], posture: 0, caps: null, radius: Move.BODY_RADIUS, chest: 1.3, top: 1.8 };
const shieldMe = (holds) => ({ pos: [0, 0, 2.8], yaw: 0, posture: 0, caps: null, holds, arms: TOOL_ARMS, radius: Move.BODY_RADIUS });
const MIND_KNOBS = { light: 1, heavy: 0, charged: 0, pauseMin: 0, pauseMax: 0, chargeMs: 900 };

test("the_clone_swings_its_weapon_not_its_shield", () => {
  const f = Bout.fighter(CLONE, PLAYER);
  for (const shield of ["round-shield", "kite-shield"]) for (const [sh, sw] of [["left", "right"], ["right", "left"]]) {
    const holds = holdsBy(CLONE, [[sh, 8, shield], [sw, 2, "broadsword"]]);
    const v = Bout.view(f, true, shieldMe(holds), SHIELD_YOU, [], rig);
    assert.equal(v.self.hand, sw, `${shield} in the ${sh}`);
    assert.equal(v.self.armed, true);
    assert.equal(v.self.style, Attack.style(TOOL_ARMS.weapons.broadsword, 1));
    assert.equal(Bout.weaponSwing(TOOL_ARMS, holds, CLONE).weapon, "broadsword");
    assert.equal(Clone.weapon(holds, CLONE, TOOL_ARMS).hand, sw);
    // its mind's order is the sword hand's
    const r = Mind.decide(Mind.create(), { ...v, self: { ...v.self, yaw: 0 } }, MIND_KNOBS, 0, () => 0.5);
    assert.ok(r.attack, `${shield} in the ${sh}: it attacks`);
    assert.equal(r.attack.hand, sw);
  }
});

test("a_clone_with_only_a_shield_shoves", () => {
  const f = Bout.fighter(CLONE, PLAYER);
  for (const shield of ["round-shield", "kite-shield"]) for (const sh of ["left", "right"]) {
    const holds = holdsBy(CLONE, [[sh, 8, shield]]);
    const v = Bout.view(f, true, shieldMe(holds), SHIELD_YOU, [], rig);
    assert.equal(v.self.hand, sh);
    assert.equal(v.self.armed, false, "a shield is not a weapon");
    assert.equal(v.self.style, "shield");
    assert.ok(v.self.reach > 0.3 && v.self.reach < 0.9, `${shield}: a short reach ${v.self.reach.toFixed(2)} m`);
    assert.equal(Clone.weapon(holds, CLONE, TOOL_ARMS).hand, sh);
    assert.equal(Bout.weaponSwing(TOOL_ARMS, holds, CLONE).weapon, shield);
    // nothing on the floor: it shoves with the shield's hand
    const near = { ...v, self: { ...v.self, yaw: 0 }, other: { ...v.other, pos: [0, 0, 2.8 - 2 * Move.BODY_RADIUS] } };
    const r = Mind.decide(Mind.create(), near, MIND_KNOBS, 0, () => 0.5);
    assert.ok(r.attack, `${shield} ${sh}: it attacks`);
    assert.equal(r.attack.hand, sh);
    assert.equal(r.take, null);
  }
});

test("a_clone_with_only_a_shield_re_arms_into_its_empty_hand", () => {
  const f = Bout.fighter(CLONE, PLAYER), items = [{ id: 1004, pos: [0.3, 0, 2.8], row: TOOL_ARMS.weapons.dagger }];
  for (const sh of ["left", "right"]) {
    const empty = sh === "left" ? "right" : "left", holds = holdsBy(CLONE, [[sh, 8, "round-shield"]]);
    const v = Bout.view(f, true, shieldMe(holds), SHIELD_YOU, items, rig);
    assert.deepEqual(v.self.empty, { left: sh !== "left", right: sh !== "right" });
    const r = Mind.decide(Mind.create(), v, MIND_KNOBS, 0, () => 0.5);
    assert.equal(r.take, 1004, sh);
    assert.equal(r.takeHand, empty, `into the empty hand, not the shield's (${sh})`);
    assert.equal(Bout.takeLine(f, r.take, null, [], r.takeHand), `swap 2 floor 1004 ${empty === "left" ? 0 : 1}`);
    // that hand cannot grasp (taken off): no take, it shoves
    f.grasp = { left: sh === "left", right: sh === "right" };
    const w = Bout.view(f, true, shieldMe(holds), SHIELD_YOU, items, rig);
    const s = Mind.decide(Mind.create(), w, MIND_KNOBS, 0, () => 0.5);
    assert.equal(s.take, null, `${sh}: no hand to take into`);
    assert.equal("takeHand" in s, false);
    f.grasp = { left: true, right: true };
  }
  // a shield on the floor is not a weapon to take up
  const v = Bout.view(f, true, shieldMe(new Map()), SHIELD_YOU, [{ id: 9, pos: [0.3, 0, 2.8], row: TOOL_ARMS.weapons["kite-shield"] }], rig);
  assert.equal(v.items[0].weapon, false);
});

// -- the buckler (stage 3D-3b, Task 2) -----------------------------------------

test("a_blade_past_the_bucklers_rim_misses_it", () => {
  // as the round shield's: a blade driven through the plate's plane 10 mm
  // outside the buckler's rim misses; 10 mm inside it meets (its half
  // thickness 2 mm, the sword's 2 mm); swept past outside, edge on, misses
  const B = TOOL_ARMS.weapons.buckler.plate.outline, half = TOOL_ARMS.weapons.buckler.plate.half_thickness_mm / 1000;
  assert.equal(half, 0.002);
  const s = plateSolid(B, PO, PE, PG, half);
  for (let i = 0; i < B.length; i++) {
    const p = B[i], q = B[(i + 1) % B.length];
    const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const out = [(q[1] - p[1]) / len, -(q[0] - p[0]) / len];
    const point = (k) => { const a = mid[0] + out[0] * k, l = mid[1] + out[1] * k; return [0, 1, 2].map((r) => PO[r] + (PE[r] * a + PG[r] * l) / 1000); };
    const through = (k) => ({ base: off(point(k), PN, -0.3), tip: off(point(k), PN, 0.3) });
    assert.equal(Bout.weaponTouch(null, through(10), [s], T_SWORD), null, `edge ${i}: 10 mm outside`);
    assert.ok(Bout.weaponTouch(null, through(-10), [s], T_SWORD), `edge ${i}: 10 mm inside`);
    const by = (k) => ({ base: off(point(10), PN, k), tip: off(point(60), PN, k) });
    assert.equal(Bout.weaponTouch(by(0.3), by(-0.3), [s], T_SWORD), null, `edge ${i}: swept past`);
  }
  // and through its face it meets
  const at = (k) => ({ base: off(off(PO, PE, -0.1), PN, k), tip: off(off(PO, PE, 0.1), PN, k) });
  assert.ok(Bout.weaponTouch(at(0.3), at(-0.3), [s], T_SWORD), "through the face");
});

// (deeper cuts, slice 7b) A weapon the straight sweep between two frames
// crosses, but the path the strike sends passes by, is not met: the server
// judges the sent path (the page and the server agree). With no `arc`, as
// before.
test("a_weapon_met_only_on_the_chord_is_not_met", () => {
  const sword = REAL.weapons.broadsword;
  // a dagger standing at x 0, z 0.5, from y 0.8 to 1.1
  const dagger = { base: [0, 0.8, 0.5], tip: [0, 1.1, 0.5], zones: [{ from: 0, to: 1, half: 0.002 }], hands: 1 };
  const at = (x) => ({ base: [x, 0.95, 0], tip: [x, 0.95, 1] });
  const prev = at(-0.3), blade = at(0.3);
  assert.ok(Bout.weaponTouch(prev, blade, [dagger], sword), "the chord crosses it");
  // the sent path, curving round it (the blade lifted over the dagger)
  const over = (x) => [0, 1, 2, 3].map((i) => ({ base: [x + i * 0.1, 1.3, 0], tip: [x + i * 0.1, 1.3, 1] }));
  assert.equal(Bout.weaponOn(prev, blade, [dagger], sword, over), null);
  assert.equal(Bout.firstTouch(prev, blade, [], 0.05, [dagger], sword, over), -1);
  // a sent path that meets it: met, where the chord says
  const through = (x) => [at(-0.05), at(0.05), at(0.15)];
  const w = Bout.weaponOn(prev, blade, [dagger], sword, through);
  assert.ok(w && Math.abs(w.u - Bout.weaponTouch(prev, blade, [dagger], sword).u) < 1e-12);
  // no arc: as weaponTouch
  assert.deepEqual(Bout.weaponOn(prev, blade, [dagger], sword), Bout.weaponTouch(prev, blade, [dagger], sword));
});
