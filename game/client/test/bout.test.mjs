// The strike glue lifted out of main.js (bout.js): a fighter's record, the
// bodies it may hit, and the strike line it builds. The player's lines are
// pinned by fixtures/player-strike-lines.json, recorded from the code before
// bout.js by tools/record-strike-lines.mjs (whose scene this reuses).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { rig, VOXEL_MM, PLAYER, CLONE, PATH_SAMPLES, CASES, US, cloneScene, playerScene } from "../tools/record-strike-lines.mjs";
import { load } from "./load.mjs";

load(["bout.js"]); // (the rest is loaded by the recording tool)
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
