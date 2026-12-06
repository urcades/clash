// The duel simulator's bow duels (the bow, slice 4: DUEL_SIM_BOW): loose
// pins, run as the owner runs them (a child process, the flag set).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SIM = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "tools", "duel-sim.mjs");
const run = (mode, seconds = 20, seeds = 2) => execFileSync(process.execPath, [SIM, String(seconds), String(seeds)], { env: { ...process.env, DUEL_SIM_BOW: mode }, encoding: "utf8" });

test("the_clones_bow_shoots_a_still_player_and_throws_its_bow_when_walked_in_on", () => {
  const out = run("clone");
  const still = out.split("\n").find((l) => l.startsWith("    its arrows:"));
  assert.ok(still && /(\d+) loosed/.test(still) && Number(still.match(/(\d+) loosed/)[1]) >= 10, out);
  const walkin = out.split(/\n(?=\S)/).find((b) => b.startsWith("walkin"));
  // (throwing, slice 3: walked in on, it throws its bow at you and draws its broadsword)
  assert.match(walkin, /its bow thrown [1-9]\d* .*drew its stowed [1-9]/, walkin);
  // its range kept with the bow in hand against a still player
  const still2 = out.split(/\n(?=\S)/).find((b) => b.startsWith("still"));
  const mean = Number(still2.match(/dist mean ([\d.]+) m/)[1]);
  assert.ok(mean >= 5 && mean <= 12, still2);
});

test("facing_your_bow_it_closes_and_fights", () => {
  const out = run("player");
  const archer = out.split(/\n(?=\S)/).find((b) => b.startsWith("archer "));
  assert.match(archer, /its first blow landed \d/, archer);
});

// (throwing, slice 3) Walked in on, then kept away from: it throws its bow,
// draws its broadsword, and (when you keep far enough long enough) goes
// back for the bow, which takes up the arrows it carried, and shoots again.
test("its_bow_thrown_it_goes_back_for_it_and_its_arrows_fill_it", () => {
  const out = run("clone", 40, 8);
  const block = out.split(/\n(?=\S)/).find((b) => b.startsWith("inaway"));
  assert.match(block, /its bow thrown 8 /, block);
  const m = block.match(/took a bow up again (\d+) .*arrows back in it (\d+); loosed after (\d+)/);
  assert.ok(m && Number(m[1]) >= 1 && Number(m[2]) >= Number(m[1]) && Number(m[3]) >= 1, block);
});
