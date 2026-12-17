import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

const { Input } = load(["movement.js", "input.js"]);
const main = fs.readFileSync(new URL("../main.js", import.meta.url), "utf8");
const eye = [0, 1.6, 0];
const deg = Math.PI / 180;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);

test("a flick fires at click time even if the mouse continues before the next frame", () => {
  const i = Input.create();
  i.locked = true;
  Input.mouse(i, 5, 2, deg * 1000);
  Input.mouseDown(i, 0);
  Input.mouseUp(i, 0);
  Input.mouse(i, 7, -1, deg * 1000);
  const pressLook = i.attackLook;
  assert.deepEqual(Input.takeAttack(i), { hand: "left", kind: "light" });
  assert.equal(i.attackLook, null);
  // A point from the previous render would be only five degrees away.
  // First person must never steer the shot back towards that point.
  const stale = () => assert.fail("unexpected camera raycast in first person");
  const shot = Input.rangedDirection(i, eye, pressLook, stale);
  close(Math.atan2(-shot[0], -shot[2]), 5 * deg);
  close(Math.asin(shot[1]), 2 * deg);
  const held = Input.rangedDirection(i, eye, null, stale);
  close(Math.atan2(-held[0], -held[2]), 12 * deg);
  close(Math.asin(held[1]), deg);
});

test("shoulder aim recomputes convergence using the press ray and rejects points behind the player", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyV", 0, false);
  Input.keyDown(i, "KeyG", 1, false);
  Input.mouse(i, 15, 0, deg * 1000);
  const shot = Input.rangedDirection(i, eye, i.attackLook, (from, look, yaw) => {
    assert.equal(from, eye);
    close(yaw, 0);
    close(look[2], -1);
    return { point: [0.55, 1.8, -10] };
  });
  close(shot[0] / -shot[2], 0.055);
  close(shot[1] / -shot[2], 0.02);
  const back = Input.rangedDirection(i, eye, i.attackLook, () => ({ point: [1, 1.6, 7] }));
  close(back[2], -1);
});

test("changing views or cancelling cannot carry an old click's aim into another shot", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyG", 0, false);
  Input.keyDown(i, "KeyV", 1, false);
  Input.mouse(i, 10, 0, deg * 1000);
  const switched = Input.rangedDirection(i, eye, i.attackLook, () => null);
  close(Math.atan2(-switched[0], -switched[2]), 10 * deg);
  Input.releaseAll(i);
  assert.equal(i.attackLook, null);
  Input.keyDown(i, "KeyV", 2, false);
  assert.ok(Input.over(i));
  Input.mouseDown(i, 0);
  assert.equal(i.attackLook, null);
});

test("the frame sends each current pose after animation and before projectile collision", () => {
  const frame = main.slice(main.indexOf("function frameOnce("));
  const human = frame.indexOf("if (DM && !HOST) dmPublish(now)");
  const bots = frame.indexOf("if (HOST) dmPublish(now)");
  const root = frame.indexOf("Motion.root(playerPose, angles, playerRoot)");
  const npc = frame.indexOf("drive(n, npcPose)");
  const flight = frame.indexOf("bowFrame(bodies, posed, now, frameMs)");
  assert.ok(root >= 0 && root < human && human < flight);
  assert.ok(npc >= 0 && npc < bots && bots < flight);
  assert.equal(frame.match(/dmPublish\(now\)/g)?.length, 2);
});
