// The live weapon (the force model, slice 1): the figures from the parts,
// the trailing step, momentum from real speed, the contact's rate limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["weapons.js", "live.js"]);
const { Live } = globalThis;

// The seed's rows (game/src/arms.rs), their parts and materials.
const MATS = { steel: { density: 7850 }, iron: { density: 7700 }, wood: { density: 700 } };
const p = (name, from_mm, to_mm, width_mm, thickness_mm, material) => ({ name, from_mm, to_mm, width_mm, thickness_mm, material });
const zone = (from_mm, to_mm, contact, extra = {}) => ({ from_mm, to_mm, contact, half_thickness_mm: 2, contact_area: 40, pointed: false, soft: false, spikes: 0, ...extra });
export const ROWS = {
  broadsword: { grip_mm: 120, length_mm: 900, hands: 1, zones: [zone(0, 900, "edged")], parts: [p("pommel", -150, -120, 28, 28, "steel"), p("grip", -120, -10, 30, 24, "wood"), p("guard", -10, 0, 160, 10, "steel"), p("blade", 0, 900, 38, 3, "steel")] },
  katana: { grip_mm: 120, length_mm: 700, hands: 1, zones: [zone(0, 700, "edged", { pointed: true })], parts: [p("grip", -270, -8, 32, 25, "wood"), p("guard", -8, 0, 75, 8, "steel"), p("blade", 0, 700, 33, 4, "steel")] },
  sledgehammer: { grip_mm: 150, length_mm: 880, hands: 2, zones: [zone(0, 820, "blunt"), zone(820, 880, "blunt")], parts: [p("haft", -150, 820, 30, 28, "wood"), p("head", 820, 880, 130, 50, "iron")] },
  spear: { grip_mm: 800, length_mm: 1600, hands: 2, zones: [zone(0, 1300, "blunt"), zone(1300, 1600, "piercing", { pointed: true })], parts: [p("shaft", -800, 1300, 28, 28, "wood"), p("head", 1300, 1600, 32, 5, "steel")] },
};
const fig = (id) => Live.inertia(ROWS[id], MATS);
const near = (a, b, d) => assert.ok(Math.abs(a - b) <= d, `${a} not within ${d} of ${b}`);

test("the figures come from the parts", () => {
  const sword = fig("broadsword"), katana = fig("katana"), hammer = fig("sledgehammer"), spear = fig("spear");
  near(sword.mass, 1.169, 0.002); near(sword.balance, 0.405, 0.002); near(sword.turn, 0.318, 0.002);
  near(katana.mass, 0.908, 0.002);
  near(hammer.mass, 3.573, 0.005);
  near(spear.mass, 1.529, 0.002);
  // the sledgehammer far harder to turn than the katana
  assert.ok(hammer.turn > 10 * katana.turn, `${hammer.turn} ${katana.turn}`);
  // the spear's hand is its base (the rear hand), any other's grip_mm behind
  assert.equal(Live.handMm(ROWS.spear), 0);
  assert.equal(Live.handMm(ROWS.broadsword), -120);
  near(spear.reach, 1.6, 1e-9);
  // the fists and a shield are not live
  assert.equal(Live.inertia({ grip_mm: 0, length_mm: 90, zones: [zone(0, 90, "blunt", { soft: true })], parts: [p("x", 0, 90, 80, 80, "wood")] }, MATS), null);
  assert.equal(Live.inertia({ ...ROWS.broadsword, plate: { outline: [] } }, MATS), null);
});

test("a light weapon comes round long before a heavy one", () => {
  const katana = Live.comeRound(fig("katana"), Live.push(1, 1));
  const sword = Live.comeRound(fig("broadsword"), Live.push(1, 1));
  const hammer = Live.comeRound(fig("sledgehammer"), Live.push(2, 1));
  const spear = Live.comeRound(fig("spear"), Live.push(2, 1));
  assert.ok(katana < 0.25, `katana ${katana}`);
  assert.ok(katana < sword && sword < hammer && spear < hammer, `${katana} ${sword} ${spear} ${hammer}`);
  assert.ok(hammer > 2 * katana, `${hammer} ${katana}`);
  // two hands push harder; tired, weaker
  assert.ok(Live.comeRound(fig("sledgehammer"), Live.push(1, 1)) > hammer);
  assert.ok(Live.comeRound(fig("katana"), Live.push(1, 0.3)) > katana);
});

test("the trailing step never flings the weapon, and never moves the target", () => {
  const f = fig("sledgehammer"), tau = Live.push(2, 1);
  for (const dt of [1 / 240, 1 / 60, 0.1, 0.5]) {
    const s = Live.create(0, 0), target = Object.freeze({ yaw: Math.PI / 2, pitch: 0 });
    let most = 0;
    for (let t = 0; t < 3; t += dt) {
      Live.step(s, target, f, tau, dt);
      most = Math.max(most, Live.wrap(s.yaw));
      assert.ok(Math.hypot(s.wy, s.wp) <= Live.whirl(f, tau) + 1e-9);
    }
    // a small overshoot at most, and there in the end
    assert.ok(most < Math.PI / 2 + 0.2, `dt ${dt}: ${most}`);
    near(s.yaw, Math.PI / 2, 0.02);
    near(s.pitch, 0, 0.02);
    assert.deepEqual(target, { yaw: Math.PI / 2, pitch: 0 });
  }
  // a turning target is followed at its own speed
  const s = Live.create(0, 0), f2 = fig("katana");
  let yaw = 0;
  for (let i = 0; i < 240; i++) { yaw += 2 / 60; Live.step(s, { yaw, pitch: 0 }, f2, Live.push(1, 1), 1 / 60); }
  near(Live.lag(s).yaw, 0, 0.1);
  near(s.wy, 2, 0.2);
});

test("momentum is mass by real speed", () => {
  const spear = fig("spear"), sword = fig("broadsword"), axis = [0, 0, 1];
  assert.equal(Live.momentum(spear, spear.head, [0, 0, 0], axis), 0);
  // walked in point first at 1.4 m/s: (M + the body's share) × v × units
  near(Live.momentum(spear, spear.head, [0, 0, 1.4], axis), (spear.mass + Live.BODY_SHARE_KG) * 1.4 * Live.UNITS_PER_NS, 1e-9);
  // the calibration (slice 2, the server's force::units_per_kns): the
  // sword's head straight across at 13.56 m/s (its keyed heavy slash by the
  // swung model), near its stored 500
  near(Live.momentum(sword, sword.head, [13.56, 0, 0], axis), 500, 5);
  // a blade presents less than its mass at its head, a hammer nearly all
  const hammer = fig("sledgehammer");
  assert.ok(Live.momentum(sword, sword.head, [1, 0, 0], axis) / Live.UNITS_PER_NS < sword.mass);
  assert.ok(Live.momentum(hammer, hammer.head, [1, 0, 0], axis) / Live.UNITS_PER_NS > 0.85 * hammer.mass);
});

test("one contact per pass through a body, and a brush is nothing", () => {
  const tr = Live.tracker();
  assert.equal(Live.may(tr, 2, true, 0.3, 0), false); // (a brush)
  // eased in, then dragged or drawn out fast: still the brush's pass
  assert.equal(Live.may(tr, 2, true, 2, 16), false);
  assert.equal(Live.may(tr, 2, false, 2, 32), false); // (out: armed again)
  assert.equal(Live.may(tr, 2, true, 2, 48), true);
  Live.sent(tr, 2, 0);
  // still in it: never again, however long and fast
  assert.equal(Live.may(tr, 2, true, 5, 1000), false);
  // out of it, then in again: after the gap only
  assert.equal(Live.may(tr, 2, false, 5, 1010), false);
  Live.sent(tr, 2, 1000);
  Live.may(tr, 2, false, 5, 1100);
  assert.equal(Live.may(tr, 2, true, 5, 1100), false);
  assert.equal(Live.may(tr, 2, true, 5, 1300), true);
});

test("the path is the weapon's travel relative to the body met", () => {
  const tr = Live.tracker(), row = ROWS.spear;
  // the weapon still, the other body walking onto it at 1.6 m/s
  Live.keep(tr, { base: [0, 1.2, 0], tip: [0, 1.2, -1.6] }, [0, 0, -2]);
  const r = Live.relative(tr, row, { base: [0, 1.2, 0], tip: [0, 1.2, -1.6] }, [0, 0, -2 + 1.6 / 60], 1 / 60);
  near(r.speed, 1.6, 1e-9);
  assert.equal(Live.contact(row, r.v, [0, 0, -1]), "point");
  assert.equal(Live.line("strike 1 spear live point 0 0 16 2"), "live 1 spear live point 0 0 16 2");
});

test("the clone is wary of a weapon held at it, and creeps under a brush", () => {
  assert.ok(Live.CREEP < Live.MIN_SPEED);
  const spear = { base: [0, 1.2, 0], tip: [0, 1.2, -1.6] };
  assert.equal(Live.wary([0, 0, -2.0], spear), true); // (just short of the point)
  assert.equal(Live.wary([0, 0, -1.8], spear), false); // (eased past it: free)
  assert.equal(Live.wary([0, 0, -1.95], spear, 0.3, [0, 0, -1.5]), true); // (walking onto it)
  assert.equal(Live.wary([0, 0, -1.95], spear, 0.3, [0.5, 0, -2.4]), false); // (stepping back and aside: free)
  assert.equal(Live.wary([0, 0, -2.6], spear), false); // (well clear of it)
  assert.equal(Live.wary([1.2, 0, -1], spear), false); // (beside it)
  assert.equal(Live.wary([0, 0, -1.8], { base: [0, 2.5, 0], tip: [0, 2.6, -1.6] }), false); // (over its head)
});

// ---- slice 1b: the weapon follows the view up and down ----

test("the weapon follows the view's pitch, and the view is never moved", () => {
  for (const id of ["katana", "broadsword", "spear", "sledgehammer"]) {
    const f = fig(id), tau = Live.push(ROWS[id].hands, 1), s = Live.create(0, 0);
    // looking up: the weapon rises after it, and is held there
    const up = Object.freeze({ yaw: 0, pitch: Live.aim(0.6) });
    for (let t = 0; t < 2; t += 1 / 60) Live.step(s, up, f, tau, 1 / 60, 0.4 + s.pitch);
    near(s.pitch, 0.6, 0.02);
    near(s.wp, 0, 0.1);
    assert.deepEqual(up, { yaw: 0, pitch: 0.6 });
    // the drawn turn from the carried pose is its whole pitch (the
    // carried pose itself is level), across only its lag
    near(Live.offset(s).pitch, 0.6, 0.02);
    near(Live.lag(s).pitch, 0, 0.02);
    // looking down: it comes down after it
    for (let t = 0; t < 2; t += 1 / 60) Live.step(s, { yaw: 0, pitch: Live.aim(-0.5) }, f, tau, 1 / 60, 0.4 + s.pitch);
    near(s.pitch, -0.5, 0.02);
  }
  // a nod is followed at its own speed (a light weapon), and a heavy one lags it
  const k = Live.create(0, -0.4), h = Live.create(0, -0.4);
  let p = -0.4, mostK = 0, mostH = 0;
  for (let i = 0; i < 30; i++) {
    p += 1.5 / 60; // 1.5 rad/s up
    Live.step(k, { yaw: 0, pitch: p }, fig("katana"), Live.push(1, 1), 1 / 60, 0.4 + k.pitch);
    Live.step(h, { yaw: 0, pitch: p }, fig("sledgehammer"), Live.push(2, 1), 1 / 60, 0.4 + h.pitch);
    mostK = Math.max(mostK, Math.abs(Live.lag(k).pitch)); mostH = Math.max(mostH, Math.abs(Live.lag(h).pitch));
  }
  assert.ok(mostK < 0.06 && mostH > 2 * mostK, `${mostK} ${mostH}`);
});

test("the arm's reach holds the weapon's pitch", () => {
  assert.equal(Live.aim(1.55), Live.LIFT_MOST);
  assert.equal(Live.aim(-1.55), -Live.DROP_MOST);
  assert.equal(Live.aim(0.3), 0.3);
  assert.equal(Live.aim(NaN), 0);
  assert.ok(Live.LIFT_MOST <= 1 && Live.DROP_MOST <= 0.7);
  // a tired sledgehammer's sag stops where the arm stops, and a fast
  // downward sweep is stopped at the arm's reach, not past it
  const f = fig("sledgehammer"), s = Live.create(0, 0);
  for (let t = 0; t < 3; t += 1 / 60) {
    Live.step(s, { yaw: 0, pitch: 0 }, f, Live.push(2, 0.3), 1 / 60, 0.4 + s.pitch);
    assert.ok(s.pitch >= -Live.DROP_MOST - 1e-12 && s.pitch <= Live.LIFT_MOST + 1e-12, `${s.pitch}`);
  }
  near(s.pitch, -Live.DROP_MOST, 1e-9);
});

test("gravity brings a weapon down quicker than the arm lifts it", () => {
  // over the same 0.6 rad (elevations 0.7 to 0.1 above level): when it first
  // arrives, and the most speed it gathers on the way (stopping it is
  // another matter: going down the arm must also hold it up, so a weak arm
  // on a heavy head brakes late and slowly, and the settle can be later)
  const down = { from: 0.3, to: -0.3 }, up = { from: -0.3, to: 0.3 };
  function go(id, hands, strength, way) {
    const f = fig(id), tau = Live.push(hands, strength), s = Live.create(0, way.from);
    let most = 0;
    for (let t = 1 / 1000; t < 3; t += 1 / 1000) {
      Live.step(s, { yaw: 0, pitch: way.to }, f, tau, 1 / 1000, 0.4 + s.pitch);
      most = Math.max(most, Math.abs(s.wp));
      if (Math.abs(way.to - s.pitch) <= 0.05) return { at: t, most };
    }
    return { at: Infinity, most };
  }
  for (const [id, hands] of [["katana", 1], ["broadsword", 1], ["spear", 2], ["sledgehammer", 2], ["sledgehammer", 1]]) {
    const d = go(id, hands, 1, down), u = go(id, hands, 1, up);
    assert.ok(Number.isFinite(u.at), `${id} never lifted`);
    assert.ok(d.at < u.at && d.most > u.most, `${id}: down ${JSON.stringify(d)} up ${JSON.stringify(u)}`);
  }
  // the heavier and the weaker the arm, the more it shows
  const gap = (id, hands, strength) => go(id, hands, strength, up).at / go(id, hands, strength, down).at;
  assert.ok(gap("sledgehammer", 2, 1) > gap("katana", 1, 1), `${gap("sledgehammer", 2, 1)} ${gap("katana", 1, 1)}`);
  assert.ok(gap("sledgehammer", 2, 0.6) > gap("sledgehammer", 2, 1));
  // both settle, and a turn across is as it was (level: no gravity's help either way)
  for (const way of [down, up]) assert.ok(Live.comeRound(fig("sledgehammer"), Live.push(2, 1), 0, 0.05, 1 / 240, way) < 1);
  near(Live.comeRound(fig("broadsword"), Live.push(1, 1)), 0.225, 0.02);
});

test("a weapon brought down across a body cuts by its vertical speed", () => {
  const sword = fig("broadsword"), axis = [0, 0, -1];
  // the head swept down at 6 m/s across the weapon: as much as swept across
  near(Live.momentum(sword, sword.head, [0, -6, 0], axis), Live.momentum(sword, sword.head, [6, 0, 0], axis), 1e-9);
  assert.ok(Live.momentum(sword, sword.head, [0, -6, 0], axis) > 20);
  // never faster than the whirl, up or down, at any frame length
  for (const dt of [1 / 240, 1 / 30, 0.2]) {
    const s = Live.create(0, Live.LIFT_MOST), f = fig("sledgehammer"), tau = Live.push(2, 1);
    for (let t = 0; t < 1; t += dt) {
      Live.step(s, { yaw: 0, pitch: -Live.DROP_MOST }, f, tau, dt, 0.4 + s.pitch);
      assert.ok(Math.hypot(s.wy, s.wp) <= Live.whirl(f, tau) + 1e-9);
    }
  }
});

// ---- meetings of weapons (the force model, slice 3) ----

// A meeting at each weapon's head, a sweep of `u` m/s into a weapon at rest.
const meet = (a, d, u, w = 0, braced = false) => {
  const fa = fig(a), fd = fig(d);
  return Live.exchange({ m: Live.presented(fa, fa.head), u }, { m: braced ? Infinity : Live.presented(fd, fd.head), w });
};

test("weapons that meet exchange momentum by mass and closing speed", () => {
  // light into heavy: the katana stops and comes back off the hammer's head
  const lh = meet("katana", "sledgehammer", 4);
  assert.ok(lh.kept < 0, `bounced: ${lh.kept}`);
  // heavy into light: the hammer bats the katana aside and keeps most of it
  const hl = meet("sledgehammer", "katana", 4);
  assert.ok(hl.kept > 0.6, `kept ${hl.kept}`);
  assert.ok(hl.dvD > 3 * Math.abs(hl.dvA), `${hl.dvD} ${hl.dvA}`);
  // the same impulse both ways, opposite
  near(hl.J, Live.presented(fig("katana"), fig("katana").head) * hl.dvD, 1e-9);
  // two moving weapons: judged on the closing speed, not as if at rest
  const rest = meet("broadsword", "broadsword", 3), into = meet("broadsword", "broadsword", 3, -3), away = meet("broadsword", "broadsword", 3, 2);
  near(into.J, 2 * rest.J, 1e-9);
  near(away.J, rest.J / 3, 1e-9);
  // parting, nothing is exchanged
  assert.equal(meet("broadsword", "broadsword", 1, 2).J, 0);
  // a braced guard: as if far heavier; what hits it bounces off whole
  const g = meet("katana", "katana", 4, 0, true);
  assert.equal(g.dvD, 0);
  near(g.kept, -Live.BOUNCE, 1e-9);
  assert.ok(g.J > meet("katana", "katana", 4).J);
});

test("a weapon knocked aside swings by its impulse and comes back by its arm, light quickly, heavy slowly", () => {
  // one impulse, a hammer's 4 m/s blow, on each weapon at its head
  const J = meet("sledgehammer", "katana", 4).J;
  const out = {};
  for (const [id, grip] of [["katana", 1], ["broadsword", 1], ["sledgehammer", 2]]) {
    const f = fig(id), s = Live.create(0, 0);
    // across: the blow travels along +x at a weapon pointing along −z
    Live.knock(s, f, f.head, [1, 0, 0], J, [0, 0, -1]);
    near(s.wy, (-J * f.head) / f.turn, 1e-9); // (+x is to the weapon's right: a turn the other way)
    assert.equal(s.wp, 0);
    out[id] = Live.comeBack(f, Live.push(grip, 1), s.wy);
  }
  // the light blade is batted well aside, the hammer barely moves
  assert.ok(out.katana.most > 4 * out.sledgehammer.most, JSON.stringify(out));
  // and each is brought back by its holder's arm in a moment
  for (const id of Object.keys(out)) assert.ok(out[id].t < 2, `${id} ${JSON.stringify(out[id])}`);
  assert.ok(out.katana.t > out.sledgehammer.t, JSON.stringify(out));
  // the same knock (the same turn) takes a heavy weapon longer to undo
  const same = (id, grip) => Live.comeBack(fig(id), Live.push(grip, 1), 6).t;
  assert.ok(same("sledgehammer", 2) > 1.5 * same("katana", 1), `${same("sledgehammer", 2)} ${same("katana", 1)}`);
  // an upward blow lifts it
  const s = Live.create(0, 0);
  Live.knock(s, fig("katana"), 0.5, [0, 1, 0], 1, [0, 0, -1]);
  assert.ok(s.wp > 0 && s.wy === 0);
});

test("the meeting point of two weapons, and the live tail", () => {
  const c = Live.closest([0, 0, 0], [1, 0, 0], [0.5, -1, 0.2], [0.5, 1, 0.2]);
  near(c.ta, 0.5, 1e-9); near(c.tb, 0.5, 1e-9); near(c.d, 0.2, 1e-9);
  assert.equal(Live.tail("right", { base: [0, 0, 0], tip: [0.2, 0, 0] }), null);
  assert.deepEqual(Live.tail("left", { base: [1.4, 0, 0], tip: [100.6, -2, 3] }), { hand: "left", live: { base: [1, 0, 0], tip: [101, -2, 3] } });
});
