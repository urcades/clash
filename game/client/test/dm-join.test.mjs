import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

test("only a bot making room gets fast, bounded join retries", async () => {
  const wait = "dm wait: a bot is leaving its place for you";
  const replies = [wait, wait, wait, wait, wait, wait, "dm full: six already fight", wait, null, "joined\n4 0 0 0 0"];
  const timers = [];
  const window = { localStorage: { getItem: (k) => k === "duel.dm.who" ? "human" : null, setItem() {} } };
  runInNewContext(readFileSync(new URL("../dm.js", import.meta.url), "utf8"), {
    window, URLSearchParams,
    document: { createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } },
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    fetch: async () => {
      const reply = replies.shift();
      if (reply === null) throw new Error("offline");
      return { ok: reply.startsWith("joined"), text: async () => reply };
    },
  });
  const starts = [];
  window.Dm.boot({ search: "?dm&guns" }, (player) => starts.push(player.id));
  for (const delay of [100, 200, 400, 800, 1000, 1000, 3000, 100, 3000, 0]) {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(timers.length, 1);
    const { fn, ms } = timers.shift();
    assert.equal(ms, delay);
    fn();
  }
  assert.deepEqual(starts, [4]);
  assert.equal(timers.length, 0);
});
