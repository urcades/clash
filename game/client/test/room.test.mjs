import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["room.js"]);
const { Room } = window;

let n = 0;
const random = (len) => Uint8Array.from({ length: len }, () => (n++ * 37) & 255);
const store = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
};

test("a tab keeps its arena id across loads", () => {
  const s = store();
  const a = Room.id(s, random);
  assert.match(a, Room.VALID);
  assert.equal(Room.id(s, random), a);
});

test("another tab gets another arena", () => {
  assert.notEqual(Room.id(store(), random), Room.id(store(), random));
});

test("blocked storage gives a fresh id, not a crash", () => {
  const blocked = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } };
  const a = Room.id(blocked, random);
  assert.match(a, Room.VALID);
  const readOnly = { getItem: () => null, setItem() { throw new Error("quota"); } };
  assert.match(Room.id(readOnly, random), Room.VALID);
});

test("a kept id the server would refuse is replaced", () => {
  const s = store();
  s.setItem("arena", "../etc");
  const a = Room.id(s, random);
  assert.match(a, Room.VALID);
  assert.equal(s.m.get("arena"), a);
});

test("the socket names its arena", () => {
  assert.equal(Room.wsUrl({ protocol: "http:", host: "localhost:8097" }, "ab12"), "ws://localhost:8097/ws?arena=ab12");
  assert.equal(Room.wsUrl({ protocol: "https:", host: "x.example" }, "ab12"), "wss://x.example/ws?arena=ab12");
});
