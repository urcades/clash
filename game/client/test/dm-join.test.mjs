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

const yard = "/place/yard.txt?h=0123456789abcdef";
const turn = () => new Promise((resolve) => setImmediate(resolve));
function planClient(fetch) {
  let socket;
  const window = { localStorage: { getItem: (k) => k === "duel.dm.who" ? "human" : null, setItem() {} } };
  const context = {
    window, fetch, URLSearchParams, setTimeout, console,
    WebSocket: class { constructor() { socket = this; } },
  };
  for (const file of ["net", "dm"]) runInNewContext(readFileSync(new URL(`../${file}.js`, import.meta.url), "utf8"), context);
  function receive(path, events) {
    window.Net.connect("ws://localhost", {
      place: (m) => events.push(m.plan),
      dmPing: (m) => events.push(m.t),
    });
    socket.onmessage({ data: `place\n2 10 99\nfrom ${path}\nchanges\n5 2 0\n` });
    socket.onmessage({ data: "dm-ping\n1" });
  }
  return { window, receive };
}

test("join starts one plan fetch before startup and the socket preserves order while it finishes", async () => {
  const calls = [], events = [];
  let finish;
  const { window, receive } = planClient(async (url) => {
    if (url === yard) {
      calls.push(url);
      return { ok: true, text: () => new Promise((resolve) => { finish = resolve; }) };
    }
    return { ok: true, headers: { get: (name) => name === "X-Clash-Plan" ? yard : null }, text: async () => "joined\n4 0 0 0 0" };
  });
  await new Promise((resolve) => window.Dm.boot({ search: "?dm&guns" }, () => { calls.push("start"); resolve(); }));
  assert.deepEqual(calls, [yard, "start"]);
  receive(yard, events);
  assert.deepEqual(events, []);
  finish("yard plan");
  await turn();
  assert.deepEqual(events, ["yard plan", "1"]);
  assert.deepEqual(calls, [yard, "start"]);
});

test("hints cannot redirect the client or override the authoritative plan and failures are retried", async () => {
  const calls = [], events = [];
  const { window, receive } = planClient(async (url) => {
    calls.push(url);
    if (calls.length === 1) throw new Error("temporary failure");
    return { ok: true, text: async () => url };
  });
  const hint = window.Net.prefetchPlan;
  for (const invalid of [null, "//host" + yard, "/place/../" + yard, "/place/yard.txt"]) hint(invalid);
  assert.deepEqual(calls, []);
  hint(yard);
  await turn();
  const hall = yard.replace("yard", "hall");
  hint(hall);
  await turn();
  assert.deepEqual(events, []);
  receive(yard, events);
  await turn();
  assert.deepEqual(calls, [yard, hall, yard]);
  assert.deepEqual(events, [yard, "1"]);
});
