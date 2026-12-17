// One fresh Shellshock match per run. See cadence.sh.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
const { load } = await import(pathToFileURL(process.env.CLASH + "/game/client/test/load.mjs"));
const { Net, Dm } = load(["dm.js", "net.js"]);
const fps = Number(process.argv[2]);
assert.ok([60, 120].includes(fps));
const host = "127.0.0.1:" + process.env.PORT;
const who = "tester";
const response = await fetch("http://" + host + Dm.joinUrl({ name: who, gunsKit: 11 }, who, true));
const joined = await response.text();
assert.ok(response.ok && Dm.joined(joined), joined);
const { id, pos } = Dm.joined(joined);
const muzzle = pos.map(x => Math.round(x * 1000));
muzzle[1] += 1250;
const pending = new Map(), ack = [];
let gun, arrows, refused = 0, solo = false;
const ws = new WebSocket("ws://" + host + "/ws?dm=" + who + "&mode=guns");
ws.onopen = () => {
  ws.send("arrows~");
  ws.send("items");
};
ws.onmessage = ({ data }) => {
  if (typeof data !== "string") return;
  const now = performance.now();
  const [kind, args] = data.split("\n", 2);
  if (kind === "dm-ping") ws.send("dm-pong " + args);
  if (kind === "dm") {
    assert.equal(data.trim().split("\n").length, 2, "expected just one player");
    solo = true;
  }
  if (kind === "holds") {
    const hand = Net.decode(data).holds.get(id + ":1");
    if (hand?.weapon === "gatling") gun = hand.item;
  }
  if (kind === "floor" && !arrows) arrows = Net.decode(data).arrows;
  if (kind === "fired") {
    const { round } = Net.decode(data);
    assert.ok(pending.has(round), "unknown or duplicate fired round " + round);
    ack.push(now - pending.get(round));
    pending.delete(round);
  }
  if (kind === "error") {
    const match = args.match(/round (\d+): the gun fires again/);
    assert.ok(match && pending.delete(Number(match[1])), args);
    refused++;
  }
};
try {
  while (!solo || !gun || !arrows) await sleep(5);
  const rounds = [...arrows]
    .filter(([, x]) => x.bow === gun && x.kind === "quiver" && x.slot < 150)
    .sort((a, b) => a[1].slot - b[1].slot)
    .map(([id]) => id);
  assert.equal(rounds.length, 150);
  await sleep(500);
  const start = performance.now() + 50;
  let ready = 0, sent = 0, maxLate = 0;
  for (let frame = 0; sent < rounds.length; frame++) {
    const t = frame * 1000 / fps;
    if (t < ready) continue;
    ready = (t - ready < 34 ? ready : t) + 30;
    const end = start + t;
    const round = rounds[sent++];
    const line = ["fire", id, round, ...muzzle, 0, 0, 1000, 0, 0, 0].join(" ");
    // Spin only at the end to reduce timer jitter. Report missed deadlines.
    if (end - performance.now() > 4) await sleep(end - performance.now() - 3);
    while (performance.now() < end) {}
    const now = performance.now();
    maxLate = Math.max(maxLate, now - end);
    pending.set(round, now);
    ws.send(line);
  }
  for (let i = 0; i < 500 && pending.size; i++) await sleep(10);
  assert.equal(pending.size, 0, "missing discharge replies");
  assert.equal(ack.length + refused, sent);
  ack.sort((a, b) => a - b);
  const pct = p => ack[Math.ceil(ack.length * p) - 1]?.toFixed(2) ?? "n/a";
  console.log(`ws gatling ${fps} Hz  ${refused}/${sent} refused  fired p50/p95 ${pct(.5)}/${pct(.95)} ms  max send late ${maxLate.toFixed(2)} ms`);
} finally {
  ws.close();
}
