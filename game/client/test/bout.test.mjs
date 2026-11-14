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
