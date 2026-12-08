// The flail swung (the flail, slice 2): a held spin gathers the head's
// speed, never past the most the arm can give it; the modes; the arm's
// give turns the right way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["weapons.js", "live.js", "chain.js", "flail.js"]);
const { Live, Flail } = globalThis;

const MATS = { iron: { density: 7700 }, wood: { density: 700 } };
// (about the shipped flail: a 0.42 m haft held 150 mm from its base, a
// 0.9 kg head on 0.4 m of chain fixed at its cap)
const ROW = {
  grip_mm: 150, length_mm: 420, hands: 1,
  zones: [{ from_mm: 0, to_mm: 390, contact: "blunt" }, { from_mm: 390, to_mm: 420, contact: "blunt" }],
  parts: [
    { name: "haft", from_mm: -150, to_mm: 390, width_mm: 30, thickness_mm: 30, material: "wood" },
    { name: "cap", from_mm: 390, to_mm: 420, width_mm: 40, thickness_mm: 40, material: "iron" },
  ],
  chain: { from: [0, 16, 0], to: [0, 2, 0], links: 6, length_mm: 400, link_g: 30, head_g: 900, head: [[0, 0, 0, 90, 90, 90]] },
};
const METRES = 0.025;

// Spins for `seconds` with the haft held still along `y` (x across it),
// then lets go; the head's speeds, one a frame.
function spin(x, y, seconds, letGo = 0) {
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const held = () => new Float64Array([...x, 0, ...y, 0, ...z, 0, 0, 1.5, 0, 1]);
  const fig = Flail.figures(ROW, MATS), tau = Live.push(1, 1, 1000), k = Flail.DEFAULTS;
  const s = Flail.create(), dt = 1 / 60, speeds = [];
  const c = Chain.create(ROW.chain, Chain.anchorOf(ROW.chain, held(), METRES));
  const frames = Math.round((seconds + letGo) / dt);
  for (let f = 0; f < frames; f++) {
    const now = f * dt * 1000, spinning = f * dt < seconds;
    Flail.frame(s, { variant: "slash" }, spinning ? "hold" : "active", now);
    const m = Flail.drive(s, held(), { chain: ROW.chain, metres: METRES, gripM: 0.16, tau, fig, now, dt, k, c });
    Chain.step(c, ROW.chain, Chain.anchorOf(ROW.chain, m, METRES), dt, null);
    Flail.sense(s, c, dt, Flail.most(fig, tau));
    speeds.push(s.head.speed);
  }
  return { speeds, most: Flail.most(fig, tau), s };
}

test("a held spin gathers speed, overhead and beside the body, never past the arm's most", () => {
  for (const [x, y] of [[[1, 0, 0], [0, 1, 0]], [[0, 1, 0], [-1, 0, 0]]]) {
    const { speeds, most } = spin(x, y, 1.5);
    const late = Math.max(...speeds.slice(60));
    assert.ok(speeds[5] < 3, `starts slow: ${speeds[5]}`);
    assert.ok(late > 5, `gathers: ${late} m/s`);
    assert.ok(Math.max(...speeds) <= most * 1.05, `${Math.max(...speeds)} over ${most}`);
  }
});

test("let go, the spin is no longer urged and the wrist eases out", () => {
  const { s } = spin([1, 0, 0], [0, 1, 0], 1, 0.3);
  assert.equal(s.mode, "release");
  assert.equal(Flail.amount(s, s.since + Flail.EASE_MS), 0);
});

test("the modes: a click swings, a hold spins, let go it is released, the stab is a jab", () => {
  assert.equal(Flail.modeOf(null, null, "spin"), "idle");
  assert.equal(Flail.modeOf({ variant: "chop" }, "windup", "idle"), "swing");
  assert.equal(Flail.modeOf({ variant: "chop" }, "hold", "swing"), "spin");
  assert.equal(Flail.modeOf({ variant: "chop" }, "active", "spin"), "release");
  assert.equal(Flail.modeOf({ variant: "chop" }, "active", "swing"), "swing");
  assert.equal(Flail.modeOf({ variant: "stab" }, "hold", "idle"), "jab");
});

test("the chain's pull turns the arm toward the head", () => {
  // the body facing -z (yaw 0), the arm held out ahead
  const sh = [0.2, 1.4, 0], hand = [0.2, 1.4, -0.6];
  const left = Flail.armTurn([-0.05, 0, 0], sh, hand, 0), up = Flail.armTurn([0, 0.05, 0], sh, hand, 0);
  assert.ok(left.yaw > 0 && Math.abs(left.pitch) < 1e-9, JSON.stringify(left));
  assert.ok(up.pitch > 0 && Math.abs(up.yaw) < 1e-9, JSON.stringify(up));
});

// (slice 3) A flail line is the strike line with the chain's point count
// after the sample count and each sample's head and chain after its haft.
test("a_flail_line_weaves_the_head_and_chain_into_the_strike_line", () => {
  const c = { n: 2, p: [0, 0.45, 0, 0, 0.25, 0, 0, 0.05, 0] };
  const s0 = Flail.sample({ base: [0, 0, 0], tip: [0, 0.45, 0] }, [0, 0.01, 0], c);
  const s1 = Flail.moved(s0, [0.1, 0, 0]);
  const strike = "strike 1 flail flail blunt 3000 0 16 2 0 0 0 0 450 0 100 0 0 100 450 0 1 2 A 1 2 3 b 1000 0";
  assert.equal(Flail.line(strike, "fstrike", [s0, s1]),
    "fstrike 1 flail flail blunt 3000 0 16 2 3 0 0 0 0 450 0 0 10 0 0 450 0 0 250 0 0 50 0 100 0 0 100 450 0 100 10 0 100 450 0 100 250 0 100 50 0 1 2 A 1 2 3 b 1000 0");
  assert.equal(Flail.line(strike, "flive", [s0]), null);
  const b = Flail.headBlade(s0);
  assert.ok(Math.abs(b.tip[1] - b.base[1] + Flail.HEAD_M) < 1e-9); // (along the chain, eye to centre: down)
});
