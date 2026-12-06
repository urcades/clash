// The duel simulator's throwing duels (throwing, slice 2: DUEL_SIM_THROW):
// loose pins, run as the owner runs them (a child process, the flag set).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SIM = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "tools", "duel-sim.mjs");
const run = (mode, seconds = 30, seeds = 2, env = {}) => execFileSync(process.execPath, [SIM, String(seconds), String(seeds)], { env: { ...process.env, DUEL_SIM_THROW: mode, ...env }, encoding: "utf8" });
const block = (out, name) => out.split(/\n(?=\S)/).find((b) => b.startsWith(`${name} `));

test("kept_away_from_the_clone_throws_its_spear_and_takes_it_up_again", () => {
  const out = run("clone");
  const keep = block(out, "spearkeep");
  const n = Number(keep.match(/its throws: (\d+)/)[1]);
  assert.ok(n >= 2, keep);
  assert.match(keep, /picked up [1-9]/, keep);
  // (a player standing still is closed on, not thrown at)
  assert.match(block(out, "spearstill"), /its throws: none/);
  // (its sword thrown with a mace stowed: it draws the mace)
  assert.match(block(out, "stowed"), /drew its stowed [1-9]/);
});

test("facing_your_throws_it_sidesteps_and_closes", () => {
  const on = block(run("player", 20, 2), "you"), off = block(run("player", 20, 2, { DUEL_SIM_THROWER: "0" }), "you");
  assert.match(on, /sidestepping your wind-ups [1-9]/, on);
  const won = (b) => Number(b.match(/wins the clone (\d+)/)[1]);
  assert.ok(won(on) > won(off), `${on}\n${off}`);
});
