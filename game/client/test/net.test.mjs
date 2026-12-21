import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["net.js"]);
const { Net } = window;
const buf = (bytes) => new Uint8Array(bytes).buffer;

test("decodes_snapshot", () => {
  // kind 1, body 1 (u32 le), count 1 (u32 le), then part 3, x -2, y 5, z 1, tissue 3, state 0, mark 0.
  const m = Net.decode(buf([1, 1, 0, 0, 0, 1, 0, 0, 0, 3, 0xfe, 5, 1, 3, 0, 0]));
  assert.equal(m.type, "snapshot");
  assert.equal(m.body, 1);
  assert.deepEqual(m.voxels, [{ part: 3, x: -2, y: 5, z: 1, tissue: 3, state: 0, mark: 0 }]);
});

test("decodes_changes", () => {
  const m = Net.decode(buf([2, 2, 0, 0, 0, 2, 0, 0, 0, 3, 0xfe, 5, 1, 0, 255, 0, 4, 1, 2, 3, 2, 1, 0]));
  assert.equal(m.type, "changes");
  assert.equal(m.body, 2);
  assert.equal(m.changes.length, 2);
  assert.deepEqual(m.changes[0], { part: 3, x: -2, y: 5, z: 1, tissue: 0, state: 255, mark: 0, removed: true });
  assert.deepEqual(m.changes[1], { part: 4, x: 1, y: 2, z: 3, tissue: 2, state: 1, mark: 0, removed: false });
});

test("decodes_tuning", () => {
  const m = Net.decode("tuning\nmove.sv_gravity 27500\ncam.fov_deg 90000");
  assert.equal(m.type, "tuning");
  assert.equal(m.values.size, 2);
  assert.equal(m.values.get("move.sv_gravity"), 27500);
  assert.equal(m.values.get("cam.fov_deg"), 90000);
});

test("decodes_anatomy_and_error", () => {
  const a = Net.decode('anatomy\n[{"id":"hips","parent":null,"pivot":[0,950,0]}]');
  assert.equal(a.type, "anatomy");
  assert.deepEqual(a.parts, [{ id: "hips", parent: null, pivot: [0, 950, 0] }]);
  assert.deepEqual(Net.decode("error\nunknown request \"x\""), { type: "error", message: 'unknown request "x"' });
});

test("unknown_frames_are_ignored", () => {
  assert.equal(Net.decode("wat\n"), null);
  assert.equal(Net.decode(buf([9, 1, 0, 0, 0, 0, 0, 0, 0])), null);
  assert.equal(Net.decode(buf([])), null);
});

test("truncated_binary_frames_are_ignored", () => {
  assert.equal(Net.decode(buf([1, 1, 0, 0, 0, 1, 0, 0, 0, 3, 0xfe])), null);
});

test("decodes_scale", () => {
  assert.deepEqual(Net.decode("scale\n20"), { type: "scale", mm: 20 });
  for (const bad of ["scale\nabc", "scale\n0", "scale\n-5", "scale\n", "scale"]) {
    assert.equal(Net.decode(bad), null, bad);
  }
});

test("decodes_arms", () => {
  const body = '{"weapons":{"broadsword":{"contact":"edged","grip_mm":120,"blade_mm":900,"half_thickness_mm":10,"contact_area":45}},'
    + '"attacks":{"broadsword/light":{"base_momentum":90,"windup_ms":180,"active_ms":160,"recover_ms":260},'
    + '"broadsword/heavy":{"base_momentum":150,"windup_ms":420,"active_ms":200,"recover_ms":480}}}';
  const m = Net.decode(`arms\n${body}`);
  assert.equal(m.type, "arms");
  assert.deepEqual(m.weapons.broadsword, { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 10, contact_area: 45 });
  assert.deepEqual(Object.keys(m.attacks), ["broadsword/light", "broadsword/heavy"]);
  assert.equal(m.attacks["broadsword/heavy"].windup_ms, 420);
  for (const bad of ["arms\n{", "arms\n", "arms", "arms\n[]", 'arms\n{"weapons":{}}', "arms\nnull"]) {
    assert.equal(Net.decode(bad), null, bad);
  }
});

test("decodes_clash", () => {
  // the attacker, the defender, the outcome (through, stopped, both), where
  // along the path and the momentum kept (thousandths), the travel × 1000
  assert.deepEqual(Net.decode("clash\n1 2 T 400 890 0 0 1000"), {
    type: "clash", attacker: 1, defender: 2, outcome: "T", atPm: 400, leftPm: 890, dir: [0, 0, 1000],
  });
  assert.equal(Net.decode("clash\n2 1 S 0 0 -707 0 707").outcome, "S");
  assert.deepEqual(Net.decode("clash\n2 1 B 999 0 -707 0 707").dir, [-707, 0, 707]);
  for (const bad of ["clash\n1 2 X 400 890 0 0 1000", "clash\n1 2 T 400 890 0 0", "clash\n1 2 T 400 890 0 0 1000 5", "clash\n", "clash\n1 2 T 4.5 890 0 0 1000"]) {
    assert.equal(Net.decode(bad), null, bad);
  }
});

test("decodes_a_clash_with_a_guard", () => {
  // the struck weapon was guarding: ` g <push_mm> <open_ms>` (open_ms 0:
  // not knocked open)
  assert.deepEqual(Net.decode("clash\n1 2 S 397 0 0 0 1000 g 21 0"), {
    type: "clash", attacker: 1, defender: 2, outcome: "S", atPm: 397, leftPm: 0, dir: [0, 0, 1000], guard: { pushMm: 21, openMs: 0 },
  });
  assert.deepEqual(Net.decode("clash\n2 1 B 500 0 -707 0 707 g 22 500").guard, { pushMm: 22, openMs: 500 });
  for (const bad of ["clash\n1 2 S 397 0 0 0 1000 g 21", "clash\n1 2 S 397 0 0 0 1000 x 21 0", "clash\n1 2 S 397 0 0 0 1000 g 2.5 0",
    "clash\n1 2 S 397 0 0 0 1000 g -1 0"]) {
    assert.equal(Net.decode(bad), null, bad);
  }
  // (3B refused a third tail figure; since 3C it is what the guard took)
  assert.equal(Net.decode("clash\n1 2 S 397 0 0 0 1000 g 21 0 4").guard.taken, 4);
});

test("a_clash_without_a_guard_decodes_as_before", () => {
  // byte for byte the 3B-1 frame, decoded to exactly the 3B-1 object (no
  // `guard` key: reading it gives nothing)
  const msg = Net.decode("clash\n1 2 T 400 890 0 0 1000");
  assert.deepEqual(msg, { type: "clash", attacker: 1, defender: 2, outcome: "T", atPm: 400, leftPm: 890, dir: [0, 0, 1000] });
  assert.equal(Object.hasOwn(msg, "guard"), false);
  assert.equal(msg.guard ?? null, null);
});

test("decodes_struck_and_caps", () => {
  assert.deepEqual(Net.decode("struck\n7 120 14 430 172 160"), {
    type: "struck", id: 7, removed: 120, crushed: 14, stoppedPm: 430, momentum: 172, absorbed: 160, pieces: [],
  });
  assert.equal(Net.decode("struck\n7 120 14 -1 172 160").stoppedPm, -1);
  for (const bad of ["struck\n7 120 14 430 172", "struck\n7 120 14 430 172 x", "struck\n", "struck\n1.5 2 3 4 5 6"]) {
    assert.equal(Net.decode(bad), null, bad);
  }
  // `<body> <parts> <caps> <lungs_pm>` (the lung share, 3C)
  assert.deepEqual(Net.decode("caps\n2 65535 63 1000"), { type: "caps", bodies: new Map([[2, { parts: 65535, caps: 63, lungsPm: 1000 }]]) });
  const two = Net.decode("caps\n1 65535 255 1000\n2 4087 192 995\n");
  assert.deepEqual(two.bodies, new Map([[1, { parts: 65535, caps: 255, lungsPm: 1000 }], [2, { parts: 4087, caps: 192, lungsPm: 995 }]]));
  // a malformed line is skipped (3B's 3-integer form is not: whole lungs)
  assert.deepEqual(Net.decode("caps\n1 2\n3 4 5\n6 7 8 -1\n9 10 11 0\n12 13 14 15 16").bodies, new Map([[3, { parts: 4, caps: 5, lungsPm: 1000 }], [9, { parts: 10, caps: 11, lungsPm: 0 }], [12, { parts: 13, caps: 14, lungsPm: 15, numb: 16, cut: 0 }]]));
  // (cords) a line may end with its numb parts' and cut tendons' bits
  assert.deepEqual(Net.decode("caps\n2 65535 63 1000 96 4096").bodies.get(2), { parts: 65535, caps: 63, lungsPm: 1000, numb: 96, cut: 4096 });
});

// (blades turned by armour, shown) when armour turned it, and where
test("struck_says_when_armour_turned_it_and_glanced_says_where", () => {
  const s = Net.decode("struck\n7 120 14 -1 172 160 0 w 1 2 4 t 380");
  assert.equal(s.turnedPm, 380);
  assert.deepEqual(s.reached, [{ body: 2, part: 4 }]);
  assert.equal(Net.decode("struck\n7 0 0 -1 172 160 0 t 0").turnedPm, 0);
  assert.equal(Net.decode("shot\n9 7 0 0 -1 172 160 0 t 12").stoppedPm, -1);
  assert.equal(Net.decode("struck\n7 0 0 -1 172 160 0 t x"), null);
  assert.deepEqual(Net.decode("glanced\n5 2 4 3 -7 1 e 150\nbad\n6 1 0 0 2 0 p 90\n").rows, [
    { attacker: 5, body: 2, part: 4, cell: [3, -7, 1], point: false, momentum: 150 },
    { attacker: 6, body: 1, part: 0, cell: [0, 2, 0], point: true, momentum: 90 },
  ]);
});

// (bodies, slice 1) the parts a blow reached, body and part pairs
test("struck_with_the_parts_it_reached_decodes", () => {
  const s = Net.decode("struck\n7 120 14 430 172 160 1 1000 w 2 2 0 1000 7");
  assert.deepEqual(s.pieces, [1000]);
  assert.deepEqual(s.reached, [{ body: 2, part: 0 }, { body: 1000, part: 7 }]);
  assert.deepEqual(Net.decode("lived\n7 120 14 430 172 160 0 w 1 1 3").reached, [{ body: 1, part: 3 }]);
  assert.equal(Net.decode("struck\n7 120 14 430 172 160 0").reached, undefined);
  for (const bad of ["struck\n7 120 14 430 172 160 0 w 2 1 3", "struck\n7 120 14 430 172 160 0 w x", "struck\n7 120 14 430 172 160 0 w"]) {
    assert.equal(Net.decode(bad), null, bad);
  }
});

// (firearms) a shot's reply carries the parts it reached as `struck` does:
// the page once dropped every such reply, so a hit body never sprayed
test("a_shot_with_the_parts_it_reached_decodes", () => {
  const s = Net.decode("shot\n8388612 12633243648 3 87 -1 682 2 5 1000 1001 1002 1003 1004 w 1 2 0");
  assert.equal(s.type, "shot");
  assert.equal(s.arrow, 8388612);
  assert.equal(s.crushed, 87);
  assert.deepEqual(s.pieces, [1000, 1001, 1002, 1003, 1004]);
  assert.deepEqual(s.reached, [{ body: 2, part: 0 }]);
  assert.equal(Net.decode("shot\n56 19277021184 1 0 -1 686 188 0").reached, undefined);
  assert.equal(Net.decode("shot\n56 19277021184 1 0 -1 686 188 0 w 2 1 3"), null);
});

test("struck_with_pieces_decodes", () => {
  const two = Net.decode("struck\n7 120 14 430 172 160 2 1000 1001");
  assert.equal(two.type, "struck");
  assert.equal(two.absorbed, 160);
  assert.deepEqual(two.pieces, [1000, 1001]);
  assert.deepEqual(Net.decode("struck\n7 120 14 430 172 160 0").pieces, []);
  for (const bad of ["struck\n7 120 14 430 172 160 2 1000", "struck\n7 120 14 430 172 160 1 1000 1001",
    "struck\n7 120 14 430 172 160 -1", "struck\n7 120 14 430 172 160 1 x"]) {
    assert.equal(Net.decode(bad), null, bad);
  }
});

test("arms_without_the_weapon_are_not_usable", () => {
  const ok = { weapons: { broadsword: { half_thickness_mm: 2 } }, attacks: { "broadsword/light": {} } };
  assert.equal(Net.usableArms(ok, "broadsword"), true);
  assert.equal(Net.usableArms({ weapons: {}, attacks: {} }, "broadsword"), false, "no current weapon");
  assert.equal(Net.usableArms({ weapons: ok.weapons }, "broadsword"), false, "no attacks");
  assert.equal(Net.usableArms({ attacks: ok.attacks }, "broadsword"), false, "no weapons");
  assert.equal(Net.usableArms({ weapons: { broadsword: 3 }, attacks: {} }, "broadsword"), false, "not a row");
  assert.equal(Net.usableArms(null, "broadsword"), false);
});

test("a_closed_socket_is_reported_then_reopened", () => {
  const sockets = [], timers = [];
  const saved = { WebSocket: globalThis.WebSocket, setTimeout: globalThis.setTimeout };
  globalThis.WebSocket = class { constructor(url) { this.url = url; this.readyState = 1; sockets.push(this); } };
  globalThis.setTimeout = (fn, ms) => timers.push({ fn, ms });
  try {
    let closed = 0;
    Net.connect("ws://x/ws", { close: () => closed++ });
    assert.equal(sockets.length, 1);
    sockets[0].onclose();
    assert.equal(closed, 1, "the handler hears of it");
    assert.equal(timers.length, 1);
    timers[0].fn();
    assert.equal(sockets.length, 2, "and the socket reopens");
    Net.connect("ws://x/ws", {}); // no close handler: nothing breaks
    sockets[2].onclose();
  } finally {
    globalThis.WebSocket = saved.WebSocket;
    globalThis.setTimeout = saved.setTimeout;
  }
});

test("send_says_whether_the_text_went", () => {
  const saved = globalThis.WebSocket;
  let socket = null;
  globalThis.WebSocket = class { constructor() { this.readyState = 1; this.sent = []; socket = this; } send(t) { this.sent.push(t); } };
  try {
    const net = Net.connect("ws://x/ws", {});
    assert.equal(net.send("strike 1"), true);
    socket.readyState = 3;
    assert.equal(net.send("strike 2"), false, "dropped while disconnected");
    assert.deepEqual(socket.sent, ["strike 1"]);
  } finally {
    globalThis.WebSocket = saved;
  }
});

test("decodes_pieces", () => {
  const frozen = "100 0 200 300 0" + " 0".repeat(35);
  const m = Net.decode(
    "pieces\n1000 1 2 5000 - 0 10 20 30 0 0 0 10000 1 2 3 4 5 6 40 " + frozen + "\n" +
    "1001 2 1 6000 sword 1 0 0 0 0 0 0 10000 0 0 0 0 0 0 0",
  );
  assert.equal(m.type, "pieces");
  assert.equal(m.pieces.size, 2);
  const p = m.pieces.get(1000);
  assert.equal(p.kind, 1);
  assert.equal(p.origin, 2);
  assert.equal(p.bornMs, 5000);
  assert.equal(p.item, null);
  assert.equal(p.rested, false);
  assert.deepEqual(p.at, [10, 20, 30, 0, 0, 0, 10000]);
  assert.deepEqual(p.vel, [1, 2, 3, 4, 5, 6]);
  assert.equal(p.frozen.length, 40);
  assert.equal(p.frozen[2], 200);
  const q = m.pieces.get(1001);
  assert.equal(q.item, "sword");
  assert.equal(q.rested, true);
  assert.deepEqual(q.frozen, []);
});

test("decodes_a_bare_pieces_frame_and_skips_bad_lines", () => {
  assert.deepEqual(Net.decode("pieces\n").pieces.size, 0);
  assert.equal(Net.decode("pieces").pieces.size, 0);
  const m = Net.decode("pieces\n1000 1 2 5000 - 0 1 2\n1002 1 2 5000 - 0 0 0 0 0 0 0 10000 0 0 0 0 0 0 0");
  assert.deepEqual([...m.pieces.keys()], [1002]);
});

test("wound patches preserve held frames and keep body and sequence order", () => {
  const row = (body, seq, size) => [body, seq, 1, 0, 3, -1, 0, 707, -707, size, 2, 0, 5000].join(" ");
  const packet = (...lines) => Net.decode(["wounds~", ...lines].join("\n"));
  const initial = Net.woundsOver(null, Net.decode(["wounds", row(2, 4, 10), row(10, 1, 3)].join("\n")));
  const replaced = Net.woundsOver(initial, packet(row(2, 4, 12)));
  assert.deepEqual([...replaced.keys()], ["2:4", "10:1"]);
  assert.equal(initial.get("2:4").size, 10);
  assert.equal(replaced.get("2:4").size, 12);
  const moved = Net.woundsOver(replaced, packet("2 4", row(1001, 4, 12), row(10, 7, 8), row(10, 2, 3)));
  assert.deepEqual([...moved.keys()], ["10:1", "10:2", "10:7", "1001:4"]);
  assert.deepEqual([...replaced.keys()], ["2:4", "10:1"]);
  assert.deepEqual([...Net.woundsOver(moved, packet("10 2")).keys()], ["10:1", "10:7", "1001:4"]);
});

test("decodes_wounds", () => {
  const m = Net.decode("wounds\n2 1 1 0 3 -1 0 707 -707 9 2 0 1731400000123\n1000 4 10 1 -2 0 1000 0 0 30 0 1 1731400000500\n");
  assert.equal(m.type, "wounds");
  assert.equal(m.wounds.size, 2);
  assert.deepEqual(m.wounds.get("2:1"), {
    body: 2, seq: 1, part: 1, cell: [0, 3, -1], out: [0, 707, -707], size: 9, cls: 2, severed: false, atMs: 1731400000123,
  });
  const p = m.wounds.get("1000:4");
  assert.equal(p.severed, true);
  assert.equal(p.cls, 0);
  assert.deepEqual(p.cell, [1, -2, 0]);
  // a bare frame is valid and empty; a short or bad line is skipped
  assert.equal(Net.decode("wounds\n2 1 1 0 3 -1 0 707 -707 9 2 0 1731400000123 7 8\n").wounds.get("2:1").size, 9, "extra numbers are ignored");
  assert.equal(Net.decode("wounds\n").wounds.size, 0);
  assert.equal(Net.decode("wounds").wounds.size, 0);
  assert.equal(Net.decode("wounds\n2 1 1 0 3\n2 2 1 0 0 0 0 0 1000 3 1 0 x\n").wounds.size, 0);
});

test("decodes_paint_and_ignores_unknown_binary_kinds", () => {
  // kind 3, count 2; a body entry (tag 0: body 2 u32, part 5, x -1, y 7, z 2, s 3); an arena entry
  // (tag 1: surface 0, u -300 i16, v 12 i16, s 1); (bodies, slice 3) a face entry (tag 2: block
  // 300 u32, face 2, u 5 i16, v -2 i16, s 2)
  const bytes = [3, 3, 0, 0, 0, 0, 2, 0, 0, 0, 5, 0xff, 7, 2, 3, 1, 0, 0xd4, 0xfe, 12, 0, 1, 2, 0x2c, 1, 0, 0, 2, 5, 0, 0xfe, 0xff, 2];
  const m = Net.decode(buf(bytes));
  assert.equal(m.type, "paint");
  assert.deepEqual(m.entries, [
    { kind: "body", body: 2, part: 5, x: -1, y: 7, z: 2, s: 3 },
    { kind: "arena", surface: 0, u: -300, v: 12, s: 1 },
    { kind: "face", block: 300, face: 2, u: 5, v: -2, s: 2 },
  ]);
  assert.equal(Net.decode(buf(bytes.slice(0, bytes.length - 1))), null); // a face entry cut short
  assert.deepEqual(Net.decode(buf([3, 0, 0, 0, 0])).entries, []);
  assert.equal(Net.decode(buf(bytes.slice(0, 12))), null); // truncated
  assert.equal(Net.decode(buf([3, 1, 0, 0, 0, 9, 0, 0])), null); // an unknown tag
  assert.equal(Net.decode(buf([7, 1, 2, 3, 4, 5, 6, 7, 8, 9])), null); // an unknown kind: nothing
  assert.equal(Net.decode(buf([3])), null);
});

test("decodes_eyes", () => {
  // one `<body> <left_ms> <right_ms>` line per body with a row; 0 is open
  assert.deepEqual(Net.decode("eyes\n2 7400 0\n1 0 1200\n"), { type: "eyes", eyes: new Map([[2, [7400, 0]], [1, [0, 1200]]]) });
  assert.deepEqual(Net.decode("eyes\n"), { type: "eyes", eyes: new Map() }, "bare: no eye is shut");
  assert.deepEqual(Net.decode("eyes"), { type: "eyes", eyes: new Map() });
  assert.deepEqual(Net.decode("eyes\n2 5\n2 -1 4\n3 10 20 30\n4 1 x\n1 10 20").eyes, new Map([[1, [10, 20]]]), "bad lines skipped");
});

test("decodes_death", () => {
  assert.deepEqual(Net.decode("death\n1 2 broadsword light slash brain edged 0\n"), {
    type: "death",
    deaths: new Map([[1, { attacker: 2, weapon: "broadsword", attack: "light", variant: "slash", cause: "brain", contact: "edged", eye: false }]]),
  });
  assert.equal(Net.decode("death\n3 4 spear thrust stab brain piercing 1").deaths.get(3).eye, true);
  assert.deepEqual(Net.decode("death\n"), { type: "death", deaths: new Map() });
  assert.deepEqual(Net.decode("death\nx y\n1 2 a b c d e").deaths.size, 0, "bad lines skipped");
});

// --- the parry (3B-3 Task 2) ---
// The grammar: `clash\n<a> <d> <T|S|B> <at_pm> <left_pm> <dx> <dy> <dz>`
// (8 words), then optionally ` g <push_mm> <open_ms>` (11), or with 3C's
// ` <taken>` after them (12), then optionally ` p <back_mm> <open_ms>` (14
// or 15: only after the guard tail). Tail figures are integers, none negative.

test("decodes_a_clash_with_a_parry", () => {
  assert.deepEqual(Net.decode("clash\n1 2 S 412 0 -600 -200 780 g 0 0 p 700 960"), {
    type: "clash", attacker: 1, defender: 2, outcome: "S", atPm: 412, leftPm: 0, dir: [-600, -200, 780],
    guard: { pushMm: 0, openMs: 0 }, parry: { backMm: 700, openMs: 960 },
  });
  assert.deepEqual(Net.decode("clash\n2 1 S 0 0 0 0 1000 g 0 0 p 0 600").parry, { backMm: 0, openMs: 600 });
});

test("a_parry_tail_needs_the_guard_tail", () => {
  for (const bad of [
    "clash\n1 2 S 412 0 0 0 1000 p 700 960", // a p tail alone (11 words)
    "clash\n1 2 S 412 0 0 0 1000 x 0 0 97 p 700 960", // 15 words without g
    "clash\n1 2 S 412 0 0 0 1000 g 0 0 97 q 700 960", // not p
    "clash\n1 2 S 412 0 0 0 1000 g 0 0 97 p 700", // 14
    "clash\n1 2 S 412 0 0 0 1000 g 0 0 97 p 700 960 1", // 16
    "clash\n1 2 S 412 0 0 0 1000 g 0 0 97 p -700 960", // negative
    "clash\n1 2 S 412 0 0 0 1000 g 0 0 97 p 700 -1",
    "clash\n1 2 S 412 0 0 0 1000 g 0 0 97 p 7.5 960", // not an integer
    "clash\n1 2 S 412 0 0 0 1000 g -1 0 97 p 700 960", // a bad guard tail
    "clash\n1 2 S 412 0 0 0 1000 g 0 0 -97 p 700 960", // a negative taken
    "clash\n1 2 X 412 0 0 0 1000 g 0 0 97 p 700 960", // a bad outcome
    "clash\n1 2 S 412 0 0 0 1000 p 700 960 g 0 0 97", // the tails swapped
  ]) assert.equal(Net.decode(bad), null, bad);
});

test("a_clash_without_a_parry_decodes_as_before", () => {
  const plain = Net.decode("clash\n1 2 T 400 890 0 0 1000");
  assert.deepEqual(plain, { type: "clash", attacker: 1, defender: 2, outcome: "T", atPm: 400, leftPm: 890, dir: [0, 0, 1000] });
  const guarded = Net.decode("clash\n1 2 S 397 0 0 0 1000 g 21 500");
  assert.deepEqual(guarded, { type: "clash", attacker: 1, defender: 2, outcome: "S", atPm: 397, leftPm: 0, dir: [0, 0, 1000], guard: { pushMm: 21, openMs: 500 } });
  for (const msg of [plain, guarded]) assert.equal(Object.hasOwn(msg, "parry"), false);
});

// --- the server's 3C frames (Task 6, commit 6d05c47) ---

test("reads_the_servers_3c_frames", () => {
  // the examples the server writes: a block, a parry, a caps frame
  const block = Net.decode("clash\n2 1 S 412 0 0 -6 1000 g 13 1050 501");
  assert.deepEqual(block.guard, { pushMm: 13, openMs: 1050, taken: 501 });
  assert.equal(Object.hasOwn(block, "parry"), false);
  const parry = Net.decode("clash\n2 1 S 380 0 835 -533 136 g 0 0 97 p 700 1460");
  assert.deepEqual(parry.guard, { pushMm: 0, openMs: 0, taken: 97 });
  assert.deepEqual(parry.parry, { backMm: 700, openMs: 1460 });
  const caps = Net.decode("caps\n1 65535 255 1000\n2 4087 192 995\n");
  assert.equal(caps.bodies.get(1).caps, 255);
  assert.equal(caps.bodies.get(2).lungsPm, 995);
});

// --- wind in the fight (3C Task 7): the guard's take and the lungs, both
// optional (a 3B frame: nothing taken, whole lungs) ---

test("decodes_what_the_guard_took", () => {
  assert.deepEqual(Net.decode("clash\n1 2 S 397 0 0 0 1000 g 21 0 88"), {
    type: "clash", attacker: 1, defender: 2, outcome: "S", atPm: 397, leftPm: 0, dir: [0, 0, 1000], guard: { pushMm: 21, openMs: 0, taken: 88 },
  });
  assert.deepEqual(Net.decode("clash\n2 1 B 500 0 -707 0 707 g 22 500 1284").guard, { pushMm: 22, openMs: 500, taken: 1284 });
  // 3B's two numbers: no take (Bout.clashed reads it as 0)
  assert.equal(Object.hasOwn(Net.decode("clash\n1 2 S 397 0 0 0 1000 g 21 0").guard, "taken"), false);
  for (const bad of ["clash\n1 2 S 397 0 0 0 1000 g 21", "clash\n1 2 S 397 0 0 0 1000 x 21 0 88", "clash\n1 2 S 397 0 0 0 1000 g 21 0 -88",
    "clash\n1 2 S 397 0 0 0 1000 g 21 0 8.8", "clash\n1 2 S 397 0 0 0 1000 g 21 0 88 4"]) {
    assert.equal(Net.decode(bad), null, bad);
  }
});

test("decodes_what_a_parrying_guard_took", () => {
  assert.deepEqual(Net.decode("clash\n1 2 S 412 0 -600 -200 780 g 0 0 97 p 700 960"), {
    type: "clash", attacker: 1, defender: 2, outcome: "S", atPm: 412, leftPm: 0, dir: [-600, -200, 780],
    guard: { pushMm: 0, openMs: 0, taken: 97 }, parry: { backMm: 700, openMs: 960 },
  });
  // 3B-3's parry frame (no take) still decodes
  assert.deepEqual(Net.decode("clash\n1 2 S 412 0 -600 -200 780 g 0 0 p 700 960").guard, { pushMm: 0, openMs: 0 });
  for (const bad of ["clash\n1 2 S 412 0 0 0 1000 g 0 0 97 p 700", "clash\n1 2 S 412 0 0 0 1000 g 0 0 -97 p 700 960", "clash\n1 2 S 412 0 0 0 1000 g 0 0 97 p 700 960 1"]) {
    assert.equal(Net.decode(bad), null, bad);
  }
});

test("decodes_lung_shares", () => {
  const caps = Net.decode("caps\n1 65535 255 1000\n2 4087 192 995\n");
  assert.deepEqual(caps.bodies, new Map([[1, { parts: 65535, caps: 255, lungsPm: 1000 }], [2, { parts: 4087, caps: 192, lungsPm: 995 }]]));
  assert.equal(Net.decode("caps\n2 1 2 0").bodies.get(2).lungsPm, 0);
  assert.equal(Net.decode("caps\n2 1 2 -1").bodies.size, 0, "a negative share is skipped");
});

test("three_integer_caps_lines_still_decode", () => {
  assert.deepEqual(Net.decode("caps\n2 65535 63"), { type: "caps", bodies: new Map([[2, { parts: 65535, caps: 63, lungsPm: 1000 }]]) });
  assert.deepEqual(Net.decode("caps\n1 65535 63\n2 65503 62 980\n").bodies, new Map([[1, { parts: 65535, caps: 63, lungsPm: 1000 }], [2, { parts: 65503, caps: 62, lungsPm: 980 }]]));
});

// -- materials and weight (stage 3D-2, Task 3) ---------------------------------

test("an_arms_frame_keeps_its_materials", () => {
  // the server's frame: top-level materials; each weapon's parts and
  // weight_g (kept as they come: the browser works the weight out itself)
  const body = '{"weapons":{"dagger":{"grip_mm":100,"length_mm":280,"hands":1,"weight_g":307,'
    + '"parts":[{"name":"pommel","from_mm":-118,"to_mm":-100,"width_mm":22,"thickness_mm":22,"material":"steel","weight_g":68}]}},'
    + '"attacks":{"dagger/light":{"base_momentum":80,"windup_ms":120,"active_ms":110,"recover_ms":180}},'
    + '"materials":{"steel":{"density":7850,"shear_y":400,"shear_f":600,"impact_y":300,"impact_f":500,"absorb_pm":50}}}';
  const m = Net.decode(`arms\n${body}`);
  assert.deepEqual(Object.keys(m).sort(), ["attacks", "materials", "type", "weapons"]);
  assert.deepEqual(m.materials, { steel: { density: 7850, shear_y: 400, shear_f: 600, impact_y: 300, impact_f: 500, absorb_pm: 50 } });
  assert.equal(m.weapons.dagger.weight_g, 307);
  assert.deepEqual(m.weapons.dagger.parts[0], { name: "pommel", from_mm: -118, to_mm: -100, width_mm: 22, thickness_mm: 22, material: "steel", weight_g: 68 });
});

test("an_arms_frame_without_materials_still_parses", () => {
  // an older server's frame: no materials; `materials` is then {}
  const m = Net.decode('arms\n{"weapons":{"broadsword":{"grip_mm":120}},"attacks":{}}');
  assert.equal(m.type, "arms");
  assert.deepEqual(m.materials, {});
  assert.deepEqual(m.weapons, { broadsword: { grip_mm: 120 } });
  for (const odd of ["null", "[]", "3", '"steel"']) {
    assert.deepEqual(Net.decode(`arms\n{"weapons":{},"attacks":{},"materials":${odd}}`).materials, {}, odd);
  }
});

// stage 3D-3: an edge a wooden shield stopped bites in: the clash frame's
// ` k <ms>` tail, last, how much longer the attacker's swing is held
test("a_clash_frame_with_a_bite", () => {
  assert.deepEqual(Net.decode("clash\n1 2 S 397 0 0 0 1000 g 21 0 4 k 180"), {
    type: "clash", attacker: 1, defender: 2, outcome: "S", atPm: 397, leftPm: 0, dir: [0, 0, 1000], guard: { pushMm: 21, openMs: 0, taken: 4 }, bite: 180,
  });
  assert.equal(Net.decode("clash\n1 2 S 397 0 0 0 1000 k 90").bite, 90);
  assert.equal(Net.decode("clash\n1 2 S 412 0 -600 -200 780 g 0 0 p 700 960 k 50").bite, 50);
  assert.deepEqual(Net.decode("clash\n1 2 S 412 0 -600 -200 780 g 0 0 p 700 960 k 50").parry, { backMm: 700, openMs: 960 });
  for (const bad of ["clash\n1 2 S 397 0 0 0 1000 k", "clash\n1 2 S 397 0 0 0 1000 k -5", "clash\n1 2 S 397 0 0 0 1000 k 2.5", "clash\n1 2 S 397 0 0 0 1000 k 5 6", "clash\n1 2 S 397 0 0 0 1000 x 5"]) {
    assert.equal(Net.decode(bad), null, bad);
  }
});

test("a_clash_frame_without_one_is_as_before", () => {
  assert.deepEqual(Net.decode("clash\n1 2 T 400 890 0 0 1000"), { type: "clash", attacker: 1, defender: 2, outcome: "T", atPm: 400, leftPm: 890, dir: [0, 0, 1000] });
  assert.equal("bite" in Net.decode("clash\n1 2 S 397 0 0 0 1000 g 21 0 4"), false);
  assert.equal(Net.decode("clash\n1 2 S 397 0 0 0 1000 g 21 0 4").bite ?? 0, 0);
});

test("a live contact's meeting of weapons decodes as a met frame (slice 3)", () => {
  assert.deepEqual(Net.decode("met\n1 2 T 400 890 0 0 1000"), {
    type: "met", attacker: 1, defender: 2, outcome: "T", atPm: 400, leftPm: 890, dir: [0, 0, 1000],
  });
  assert.deepEqual(Net.decode("met\n1 2 S 400 0 0 0 1000 g 8 0 35").guard, { pushMm: 8, openMs: 0, taken: 35 });
  assert.equal(Net.decode("met\n1 2 X 400 890 0 0 1000"), null);
});

test("(the arena, slices 4-5) the place frame's changes and the blocks frame: block, level, drop", () => {
  const p = Net.decode("place\n2 10 99\nplan 2\nchanges\n61000 4 0\n61001 0 2700\n");
  assert.deepEqual(p.changes, [[61000, 4, 0], [61001, 0, 2700]]);
  assert.equal(p.plan, "plan 2\n");
  // (cached plans) a `from` line: the plan is fetched from that file
  const f = Net.decode("place\n2 10 99\nfrom /place/yard.txt?h=00ff\nchanges\n5 2 0\n");
  assert.equal(f.from, "/place/yard.txt?h=00ff");
  assert.equal(f.plan, null);
  assert.deepEqual(f.changes, [[5, 2, 0]]);
  assert.deepEqual(Net.decode("blocks\n5 2 0\n"), { type: "blocks", changes: [[5, 2, 0]] });
  assert.deepEqual(Net.decode("blocks\n"), { type: "blocks", changes: [] });
  assert.deepEqual(Net.decode("blocks~\n5 0 0\n7 4 0\n"), { type: "blocks", changes: [[5, 0, 0], [7, 4, 0]], partial: true });
});

// (persistence) a `pieces~` frame: changed lines and gone ids
test("decodes_a_pieces_delta", () => {
  const m = Net.decode("pieces~\n1002 2 1 5000 sword 1 0 0 0 0 0 0 10000 0 0 0 0 0 0 0\n-1000\n");
  assert.equal(m.type, "pieces");
  assert.equal(m.delta, true);
  assert.deepEqual([...m.pieces.keys()], [1002]);
  assert.deepEqual(m.gone, [1000]);
});
