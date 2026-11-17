// The clever clone's senses (senses.js, stage 3E's fourth slice; design
// section 4): its field of view, the moment late, memory, hearing and touch,
// one eye and none, being surprised from behind; and with the senses off
// (clone.senses 0, clone.mind 0, the dials not told) every decision exactly
// as before.
import test from "node:test";
import assert from "node:assert/strict";
import { rig } from "../tools/record-strike-lines.mjs";
import { load } from "./load.mjs";

load(["rack.js", "wind.js", "mind.js", "bout.js", "feet.js", "senses.js"]);
const { Senses, Feet, Mind, Clone } = window;
void rig;

const DEG = Math.PI / 180;
const KNOBS = { light: 0.6, heavy: 0.25, charged: 0.15, pauseMin: 400, pauseMax: 900, chargeMs: 800, cloneRest: 200, cloneReady: 700 };
const CLEVER = { ...KNOBS, mind: 1, skill: 5, bold: 0.4, fear: 0.6, fleeRun: 1 };
const SENSING = { ...CLEVER, senses: 1 };
const TWO = { left: 0, right: 0 }, LEFT_LOST = { left: 1, right: 0 }, NONE = { left: 1, right: 1 };
const SWORD = 1.3186;
const lcg = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const half = () => 0.5; // (no error drawn: 2 × 0.5 − 1 = 0)
const toward = (a, b) => Math.atan2(a[0] - b[0], a[2] - b[2]);
const wrapA = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
function view(self = {}, other = {}, top = {}) {
  const v = {
    fighting: true,
    self: { pos: [0, 0, 0], yaw: 0, posture: 0, alive: true, awake: true, grasp: { left: true, right: true }, armed: true, reach: 1.4, radius: 0.3, swinging: false, readyAt: 0, style: "blade", hand: "right", wind: 1000, capacity: 1000, ...self },
    other: { pos: [0, 0, -1.2], radius: 0.3, alive: true, awake: true, down: false, chest: 1.3, top: 1.8, reach: SWORD, yaw: 0, swinging: false, centre: null, head: null, ...other },
    items: [], rack: [], ...top,
  };
  if (!("yaw" in self)) v.self.yaw = toward(v.self.pos, v.other.pos);
  return v;
}
// a point `d` m from the origin at bearing `b` rad off the front of a clone
// facing −z (yaw 0), its left (−x) positive
const at = (b, d) => [-Math.sin(b) * d, 0, -Math.cos(b) * d];
const flatDist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

// ---- 1. sight ----
test("two_eyes_see_100_degrees_each_side_one_eye_60_across_none_nothing", () => {
  const f2 = Senses.field(TWO, {});
  assert.ok(Math.abs(f2.left - 100 * DEG) < 1e-12 && Math.abs(f2.right - 100 * DEG) < 1e-12);
  const f1 = Senses.field(LEFT_LOST, {});
  assert.ok(Math.abs(f1.left - 60 * DEG) < 1e-12 && Math.abs(f1.right - 100 * DEG) < 1e-12);
  assert.deepEqual(Senses.field(NONE, {}), { left: 0, right: 0 });
  // (a swollen eye half cleared: 0.49 sees, 0.5 does not)
  assert.ok(Senses.field({ left: 0.49, right: 1 }, {}).left > 0);
  assert.equal(Senses.field({ left: 0.5, right: 1 }, {}).left, 0);
  // the knobs move the angles
  const k = Senses.field(TWO, { eyeOut: 80 * DEG, eyeIn: 30 * DEG });
  assert.ok(Math.abs(k.left - 80 * DEG) < 1e-12);
});

test("it_sees_only_inside_its_field_from_its_facing", () => {
  for (const [b, eyes, seen] of [[99, TWO, true], [101, TWO, false], [-99, TWO, true], [-101, TWO, false], [59, LEFT_LOST, true], [61, LEFT_LOST, false], [-99, LEFT_LOST, true], [0, NONE, false]]) {
    const s = Senses.create();
    for (let now = 0; now <= 1000; now += 1000 / 60) Senses.perceive(s, view({ yaw: 0 }, { pos: at(b * DEG, 3) }), eyes, SENSING, now, half);
    assert.equal(s.belief.kind === "sees", seen, `bearing ${b}`);
  }
  // turning the body moves the edge: the same point, the clone turned 30° toward it
  const s = Senses.create();
  for (let now = 0; now <= 1000; now += 1000 / 60) Senses.perceive(s, view({ yaw: 30 * DEG }, { pos: at(125 * DEG, 3) }), TWO, SENSING, now, half);
  assert.equal(s.belief.kind, "sees");
});

// ---- 2. the moment late ----
test("it_acts_on_the_player_as_they_were_a_reaction_time_ago", () => {
  for (const [skill, react] of [[0, 450], [5, 250], [10, 180]]) {
    assert.equal(Senses.figures({ skill }).reactMs, react);
    const s = Senses.create(), knobs = { ...SENSING, skill, lead: 0 }; // (lead 0: the lateness itself, not its leading: clone fix 2)
    for (let i = 0; i <= 150; i++) {
      const now = i * 1000 / 60, x = -1 + now / 1000; // (walking along x at 1 m/s, 3 m ahead)
      const p = Senses.perceive(s, view({ yaw: 0 }, { pos: [x, 0, -3] }), TWO, knobs, now, half);
      if (now < react) continue;
      const age = (x - p.other.pos[0]) * 1000;
      assert.ok(age >= react - 1e-6 && age < react + 1000 / 60 + 1e-6, `skill ${skill} at ${now}: ${age} ms old`);
    }
  }
  // the trim, never under the floor
  assert.equal(Senses.figures({ skill: 10, react: 0.1 }).reactMs, 180);
  assert.equal(Senses.figures({ skill: 5, react: 2 }).reactMs, 500);
});

// clone fix 2: seeing them move it leads them, by its skill, from its own late copies
test("it_leads_a_moving_player_by_its_skill_and_never_a_still_one", () => {
  const ahead = (skill, speed) => {
    const s = Senses.create();
    let p, x;
    for (let i = 0; i <= 120; i++) {
      const now = i * 1000 / 60;
      x = -1 + speed * now / 1000;
      p = Senses.perceive(s, view({ yaw: 0 }, { pos: [x, 0, -3] }), TWO, { ...SENSING, skill }, now, half);
    }
    return p.other.pos[0] - x; // (m past where they truly are)
  };
  assert.equal(ahead(5, 0), 0);
  const lo = ahead(0, 1), mid = ahead(5, 1), hi = ahead(10, 1);
  assert.ok(lo < 0 && mid > lo && hi > mid, `skill 0 ${lo}, 5 ${mid}, 10 ${hi}`);
  // skill 10: about where they will be its STRIKE time on (its own lateness made up)
  assert.ok(hi > 0.1 && hi < 0.3, `skill 10 ${hi}`);
});

test("what_is_newer_than_its_reaction_time_cannot_change_what_it_decides", () => {
  const go = (late) => {
    const s = Senses.create(), f = Feet.create(), m = Mind.create(), rng = lcg(4), out = [];
    for (let i = 0; i <= 180; i++) {
      const now = i * 1000 / 60;
      // (the truth changes wildly in the last 250 ms only, from 2 s on)
      const p = late && now > 2750 ? [1.5, 0, -0.9] : [0, 0, -2];
      const pv = Senses.perceive(s, view({ yaw: 0 }, { pos: p, swinging: late && now > 2750 }), TWO, SENSING, now, rng);
      out.push(Senses.steer(s, Feet.decide(f, m, pv, SENSING, now, rng), pv, m, now));
    }
    return out;
  };
  assert.deepEqual(go(true), go(false));
});

// ---- 3. memory ----
test("out_of_sight_it_guesses_on_then_holds_then_loses_them_and_searches", () => {
  const s = Senses.create(), f = Feet.create(), m = Mind.create();
  const path = (now) => at((-80 - 20 * now / 1000) * DEG, 3); // (round its right side, out past 100° at 1 s)
  let left = null, lastSeen = null;
  const guessAt = [];
  for (let i = 0; i <= 60 * 9; i++) {
    const now = i * 1000 / 60, p = path(now);
    const pv = Senses.perceive(s, view({ yaw: 0 }, { pos: p, centre: [p[0], 1, p[2]] }), TWO, SENSING, now, half);
    const d = Senses.steer(s, Feet.decide(f, m, pv, SENSING, now, half), pv, m, now);
    const k = s.belief.kind;
    if (k === "sees") lastSeen = pv.other.pos.slice();
    if (k !== "sees" && lastSeen && left === null) left = now;
    if (k === "memory") {
      assert.equal(d.attack, null, "it never strikes what it does not see");
      guessAt.push([now, pv.other.pos.slice()]);
    }
    if (k === "lost") {
      assert.deepEqual(d.goal, [0, 0]);
      assert.equal(d.attack, null);
    }
  }
  assert.ok(left > 1000 && left < 1600, `noticed gone at ${left}`);
  // it carries them on along their way for GUESS_MS, then holds the guess
  const held = guessAt.filter(([t]) => t > left + Senses.GUESS_MS + 100).map(([, p]) => p);
  assert.ok(flatDist(held[0], lastSeen) > 0.5, "the guess went on along their way");
  assert.ok(flatDist(held[0], held[held.length - 1]) < 1e-9, "then it holds");
  // lost: memory_ms after it last saw them, it turns round searching
  assert.equal(s.belief.kind, "lost");
  const a = Senses.steer(s, { goal: [9, 9], face: 0, attack: null }, view({ yaw: 0 }), m, 8000).face;
  const b = Senses.steer(s, { goal: [9, 9], face: 0, attack: null }, view({ yaw: 0 }), m, 8500).face;
  assert.ok(Math.abs(wrapA(b - a) - Senses.SEARCH_RATE * 0.5) < 1e-9);
  assert.match(Senses.note(s, { pos: [0, 0, 0], yaw: 0 }, 8000), /^lost you \d+\.\d s ago, searching$/);
});

test("it_remembers_the_weapon_it_last_saw", () => {
  const s = Senses.create();
  for (let now = 0; now <= 1000; now += 1000 / 60) Senses.perceive(s, view({ yaw: 0 }, { pos: at(0, 3), reach: SWORD }), TWO, SENSING, now, half);
  let p;
  for (let now = 1000; now <= 2500; now += 1000 / 60) p = Senses.perceive(s, view({ yaw: 0 }, { pos: at(170 * DEG, 3), reach: 2.2 }), TWO, SENSING, now, half);
  assert.equal(s.belief.kind, "memory");
  assert.equal(p.other.reach, SWORD);
});

// ---- 4. hearing and touch ----
test("it_hears_a_noise_within_its_reach_only_and_never_itself", () => {
  const me = { id: 2, pos: [0, 0, 0] };
  for (const [d, heard] of [[1.99, true], [2.01, false]]) {
    const s = Senses.create();
    assert.equal(Senses.hear(s, { kind: "step", pos: at(Math.PI, d), reach: 2, t: 0, by: 1 }, me, SENSING, half), heard, `${d} m`);
  }
  assert.equal(Senses.hear(Senses.create(), { kind: "step", pos: at(Math.PI, 1), reach: 2, t: 0, by: 2 }, me, SENSING, half), false);
  // a running step carries RUN_LOUD times as far; skill sharpens the ear
  assert.equal(Senses.hear(Senses.create(), { kind: "step", pos: at(Math.PI, 5), reach: 2 * Senses.RUN_LOUD, t: 0, by: 1 }, me, SENSING, half), true);
  assert.equal(Senses.hear(Senses.create(), { kind: "step", pos: at(Math.PI, 2.3), reach: 2, t: 0, by: 1 }, me, { ...SENSING, skill: 10 }, half), true);
  assert.equal(Senses.hear(Senses.create(), { kind: "step", pos: at(Math.PI, 1.7), reach: 2, t: 0, by: 1 }, me, { ...SENSING, skill: 0 }, half), false);
  assert.equal(Senses.hear(Senses.create(), { kind: "step", pos: at(Math.PI, 1), reach: 2, t: 0, by: 1 }, me, { ...SENSING, hear: 0 }, half), false);
  // off, nothing is heard
  assert.equal(Senses.hear(Senses.create(), { kind: "step", pos: at(Math.PI, 1), reach: 2, t: 0, by: 1 }, me, CLEVER, half), false);
});

test("a_noise_behind_turns_it_after_its_reaction_time_and_a_blow_at_once", () => {
  const s = Senses.prime(Senses.create(), view().other, 0), f = Feet.create(), m = Mind.create();
  const behind = at(Math.PI, 1.8), me = { id: 2, pos: [0, 0, 0], yaw: 0 };
  const frame = (now) => {
    const pv = Senses.perceive(s, view({ yaw: 0 }, { pos: behind }), TWO, SENSING, now, half);
    return { pv, d: Senses.steer(s, Feet.decide(f, m, pv, SENSING, now, half), pv, m, now) };
  };
  for (let now = 0; now < 1000; now += 1000 / 60) frame(now);
  Senses.hear(s, { kind: "step", pos: behind, reach: 2, t: 1000, by: 1 }, me, SENSING, lcg(9));
  assert.notEqual(frame(1249).pv.other.pos[2] > 0, true, "not yet: still where it last saw them");
  const { pv, d } = frame(1251);
  assert.equal(s.belief.kind, "heard");
  assert.ok(flatDist(pv.other.pos, behind) <= Senses.PLACE * 1.8 + 1e-9, "placed roughly");
  assert.ok(Math.abs(wrapA(d.face - Math.PI)) < 0.6, `it turns to it: ${d.face}`);
  assert.equal(d.attack, null);
  assert.match(Senses.note(s, me, 1251), /^heard a step behind 0\.3 s ago$/);
  // struck from its right: felt at once
  const t = Senses.create();
  Senses.struck(t, [0.4, 1.2, 0], me, 500);
  const q = Senses.perceive(t, view({ yaw: 0 }, { pos: at(Math.PI, 1) }), TWO, SENSING, 500, half);
  assert.equal(t.belief.kind, "heard");
  assert.ok(q.other.pos[0] > 0.7 && Math.abs(q.other.pos[2]) < 1e-9, "on the side the blow landed");
});

// ---- 5. one eye and none ----
test("one_eyed_it_notices_late_on_its_blind_side_and_misjudges_distance_twice_as_much", () => {
  const ageOf = (b) => {
    const s = Senses.create();
    let p;
    for (let i = 0; i <= 90; i++) {
      const now = i * 1000 / 60;
      p = Senses.perceive(s, view({ yaw: 0 }, { pos: [at(b, 3)[0] + now / 1000, 0, -2.4] }), LEFT_LOST, { ...SENSING, lead: 0 }, now, half);
    }
    return (at(b, 3)[0] + 1.5 - p.other.pos[0]) * 1000;
  };
  const good = ageOf(-30 * DEG), blindSide = ageOf(30 * DEG);
  assert.ok(good >= 250 && good < 268, `good side ${good}`);
  assert.ok(blindSide >= 375 && blindSide < 392, `blind side ${blindSide}`);
  const spread = (eyes) => {
    let most = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const s = Senses.prime(Senses.create(), view({}, { pos: at(-20 * DEG, 2) }).other, 0);
      const u = (seed - 0.5) / 200, q = Senses.perceive(s, view({ yaw: 0 }, { pos: at(-20 * DEG, 2) }), eyes, SENSING, 1, () => u);
      most = Math.max(most, Math.abs(flatDist(q.other.pos, [0, 0, 0]) - 2));
    }
    return most;
  };
  const two = spread(TWO), one = spread(LEFT_LOST);
  // (clone fix 1: the error is its aim, ±0.06 m at skill 5, no longer 3 × that)
  assert.ok(two <= 0.06 + 1e-9 && two > 0.05, `two eyes ${two}`);
  assert.ok(one <= 0.12 + 1e-9 && one > 0.1, `one eye ${one}`);
  // skill narrows it
  assert.ok(Math.abs(Senses.figures({ skill: 0 }).rangeErr - 0.12) < 1e-9 && Math.abs(Senses.figures({ skill: 10 }).rangeErr - 0.02) < 1e-9);
});

test("blind_it_never_starts_a_blow_but_swings_at_a_noise_in_its_reach_or_a_blow_felt", () => {
  const me = { id: 2, pos: [0, 0, 0], yaw: 0 };
  // nothing heard: no blow over 10 s, however near the player stands
  {
    const s = Senses.prime(Senses.create(), view().other, 0), f = Feet.create(), m = Mind.create(), rng = lcg(2);
    for (let i = 0; i < 600; i++) {
      const now = i * 1000 / 60, pv = Senses.perceive(s, view({ yaw: 0 }, { pos: at(0, 1) }), NONE, SENSING, now, rng);
      assert.equal(Senses.steer(s, Feet.decide(f, m, pv, SENSING, now, rng), pv, m, now).attack, null);
    }
    assert.match(Senses.note(s, me, 9000), /^blind, heard nothing$/);
  }
  // a step heard 0.9 m ahead: once noticed, a light blow at chest height there
  {
    const s = Senses.create(), m = Mind.create();
    Senses.hear(s, { kind: "step", pos: at(0, 0.9), reach: 2, t: 0, by: 1 }, me, SENSING, half);
    const v = view({ yaw: 0 }, { pos: at(0, 0.9) });
    let pv = Senses.perceive(s, v, NONE, SENSING, 200, half);
    assert.equal(Senses.steer(s, { goal: null, face: 0, attack: null }, pv, m, 200).attack, null, "not yet noticed");
    pv = Senses.perceive(s, v, NONE, SENSING, 300, half);
    assert.deepEqual(Senses.steer(s, { goal: null, face: 0, attack: null }, pv, m, 300).attack, { kind: "light", holdMs: 0, height: 1.3, hand: "right" });
    pv = Senses.perceive(s, v, NONE, SENSING, 900, half);
    assert.equal(Senses.steer(s, { goal: null, face: 0, attack: null }, pv, m, 900).attack, null, "stale");
  }
  // a noise out of its reach: it walks there, facing it, no blow
  {
    const s = Senses.create(), m = Mind.create();
    Senses.hear(s, { kind: "swing", pos: at(Math.PI / 2, 2.4), reach: 2.5, t: 0, by: 1 }, me, SENSING, half);
    const pv = Senses.perceive(s, view({ yaw: 0 }), NONE, SENSING, 300, half);
    const d = Senses.steer(s, { goal: null, face: 0, attack: null }, pv, m, 300);
    assert.equal(d.attack, null);
    assert.ok(d.goal[0] < -1, `toward it: ${d.goal}`);
  }
  // struck from behind: it turns there and swings once turned
  {
    const s = Senses.create(), m = Mind.create();
    Senses.struck(s, [0, 1.2, 0.3], me, 100);
    let pv = Senses.perceive(s, view({ yaw: 0 }), NONE, SENSING, 100, half);
    const d = Senses.steer(s, { goal: null, face: 0, attack: null }, pv, m, 100);
    assert.ok(Math.abs(wrapA(d.face - Math.PI)) < 1e-9 && d.attack === null);
    pv = Senses.perceive(s, view({ yaw: Math.PI }), NONE, SENSING, 300, half);
    assert.ok(Senses.steer(s, { goal: null, face: 0, attack: null }, pv, m, 300).attack);
  }
});

// ---- 6. surprised from behind ----
// A seeded bout at 60 Hz: the clone (Clone.step, its full walk 1.6 m/s, its
// turn rate) on its senses and feet; the player follows `path(now)`, a step
// heard every STRIDE m (Noise's step, 2 m; running RUN_LOUD times that).
const STRIDE = 0.7;
const PRIMED_MS = Senses.REACT[0] + Senses.FRESH_MS; // (how long a new clone's knowledge counts as seeing)
function bout(seconds, path, { running = false, primeAt = at(0, 3), knobs = SENSING, seed = 5 } = {}) {
  const c = Clone.create(), rng = lcg(seed), f = Feet.create(), m = Mind.create(), dt = 1 / 60, frames = [];
  c.pos = [0, 0, 0];
  c.yaw = 0;
  const s = Senses.prime(Senses.create(), view({}, { pos: primeAt, yaw: Math.PI }).other, 0);
  let walked = 0, prev = path(0, c.pos);
  for (let i = 0; i < seconds * 60; i++) {
    const now = i * 1000 * dt, p = path(now, c.pos);
    walked += flatDist(p, prev);
    prev = p;
    if (walked >= STRIDE) {
      walked -= STRIDE;
      Senses.hear(s, { kind: "step", pos: p, reach: 2 * (running ? Senses.RUN_LOUD : 1), t: now, by: 1 }, { id: 2, pos: c.pos }, knobs, rng);
    }
    const pv = Senses.perceive(s, view({ pos: c.pos.slice(), yaw: c.yaw }, { pos: p, centre: [p[0], 1, p[2]], yaw: toward(p, c.pos) + Math.PI }), TWO, knobs, now, rng);
    const d = Senses.steer(s, Feet.decide(f, m, pv, knobs, now, rng), pv, m, now);
    frames.push({ now, kind: s.belief.kind, pos: c.pos.slice(), yaw: c.yaw, p, d });
    Clone.step(c, dt, pv.other.pos, 0, { goal: d.goal, face: d.face, walk: Number.isFinite(d.pace) ? Math.min(1.6, d.pace) : 1.6 });
  }
  return frames;
}
// round the clone at `r` m from bearing `from` to `to` (degrees, its left
// positive) at `speed` m/s, about where it started; then straight at it,
// to `close` m from where it is
const arc = (r, from, to, speed, close = r) => {
  let p = null, last = 0;
  return (now, c) => {
    const t = now / 1000, span = Math.abs(to - from) * DEG * r / speed;
    if (t <= span) last = t;
    if (t <= span) return (p = at((from + Math.sign(to - from) * (t / span) * Math.abs(to - from)) * DEG, r));
    const dx = c[0] - p[0], dz = c[2] - p[2], l = Math.hypot(dx, dz), step = Math.min(Math.max(0, l - close), speed * (t - last));
    last = t;
    if (l > 1e-9) p = [p[0] + dx / l * step, 0, p[2] + dz / l * step];
    return p;
  };
};

test("a_player_who_walks_a_wide_arc_out_of_its_sight_reaches_its_back_unseen_and_unheard", () => {
  // last seen ahead; already slipped out past its left edge, the player
  // walks (2.8 m/s) round at 2.5 m to straight behind it, then in to 2.1 m
  const frames = bout(3, arc(2.6, 115, 180, 2.8, 2.1), { primeAt: at(0, 1.5) });
  // (past the first moment, when it still has the place it came in knowing)
  for (const fr of frames.filter((f) => f.now > PRIMED_MS)) {
    assert.notEqual(fr.kind, "sees", `seen at ${fr.now}`);
    assert.notEqual(fr.kind, "heard", `heard at ${fr.now}`);
    assert.equal(fr.d.attack, null);
  }
  const last = frames[frames.length - 1];
  const b = Senses.bearing({ pos: last.pos, yaw: last.yaw }, last.p);
  assert.ok(Math.abs(b) > 110 * DEG, `behind it, outside its field: ${b / DEG}°`);
  assert.ok(flatDist(last.pos, last.p) < 2.15, `close behind it: ${flatDist(last.pos, last.p)} m`);
});

test("a_player_who_runs_the_same_arc_is_heard_and_turned_to", () => {
  const frames = bout(4, arc(2.6, 115, 180, 8, 2.3), { running: true, primeAt: at(0, 1.5) });
  const heard = frames.findIndex((fr) => fr.kind === "heard");
  assert.ok(heard >= 0, "heard");
  assert.ok(frames.slice(heard).some((fr) => fr.kind === "sees"), "and turned till it saw them");
});

test("with_the_player_out_of_its_field_and_silent_where_they_truly_are_changes_nothing", () => {
  const knobs = { ...SENSING, memoryMs: 60000 }; // (it never turns round searching here)
  // (4.5 s: with clone fix 1's smaller range error its circling of where it
  // remembers them turns its field onto the true player at about 5 s)
  const still = bout(4.5, () => at(150 * DEG, 4), { knobs });
  const moving = bout(4.5, (now) => at((150 + 20 * Math.sin(now / 300)) * DEG, 4 + Math.sin(now / 500)), { knobs });
  // (both stay out of its field all along)
  for (const fr of [...still, ...moving].filter((f) => f.now > PRIMED_MS)) assert.ok(fr.kind !== "sees" && fr.kind !== "heard", `${fr.kind} at ${fr.now}`);
  assert.deepEqual(moving.map((f) => f.d), still.map((f) => f.d));
});

// ---- 7. senses off: exactly as before ----
// Mind.decide's decisions for the feet test's views, recorded before feet.js
// (feet.test.mjs's PLAIN), and the clever feet's for the same views.
const CASES = () => [
  view(), view({}, { pos: [0, 0, -5] }), view({ pos: [3, 0, 1] }, { pos: [-1, 0, -2] }), view({ swinging: true }),
];
const LIGHT = { kind: "light", holdMs: 0, height: 1.3, hand: "right" };
const D = (goal, face, attack, extra = {}) => ({ goal, face, attack, take: null, crouch: false, resting: false, ...extra });
const PLAIN = [D([0, -0.010000000000000009], 0, LIGHT), D([0, -3.81], 0, null), D([-0.04800000000000004, -1.286], 0.9272952180016122, null), D([0, -0.010000000000000009], 0, null)];

test("senses_off_the_view_is_the_truth_and_every_decision_is_as_before", () => {
  for (const knobs of [{ ...CLEVER, senses: 0 }, CLEVER, { ...SENSING, mind: 0 }, { ...KNOBS, senses: 1 }]) {
    const v = view(), s = Senses.create();
    assert.equal(Senses.perceive(s, v, NONE, knobs, 0, half), v);
    const d = { goal: [1, 2], face: 0, attack: LIGHT };
    assert.equal(Senses.steer(s, d, v, Mind.create(), 0), d);
  }
  // the plain mind (clone.mind 0) through senses switched on in the panel: as recorded
  const plainKnobs = { ...KNOBS, mind: 0, skill: 5, bold: 0.4, senses: 1 };
  CASES().forEach((v0, i) => {
    const v = v0;
    const rng = lcg(11), m = Mind.create(), f = Feet.create(), s = Senses.create();
    for (const now of [0, 500, 2000]) {
      const pv = Senses.perceive(s, v, TWO, plainKnobs, now, rng);
      assert.deepEqual(Senses.steer(s, Feet.decide(f, m, pv, plainKnobs, now, rng), pv, m, now), PLAIN[i], `case ${i} at ${now}`);
    }
  });
  // the clever feet with clone.senses 0: frame for frame what Feet.decide gives on the truth
  const a = [], b = [];
  for (const [list, through] of [[a, true], [b, false]]) {
    const rng = lcg(3), m = Mind.create(), f = Feet.create(), s = Senses.create(), off = { ...CLEVER, senses: 0 };
    for (let i = 0; i < 300; i++) {
      const now = i * 1000 / 60, v = view({ pos: [0, 0, 0], yaw: 0 }, { pos: [Math.sin(now / 700), 0, -1.5 - 0.5 * Math.cos(now / 900)] });
      const pv = through ? Senses.perceive(s, v, TWO, off, now, rng) : v;
      const d = Feet.decide(f, m, pv, off, now, rng);
      list.push(through ? Senses.steer(s, d, pv, m, now) : d);
    }
  }
  assert.deepEqual(a, b);
});

test("a_new_clone_knows_where_the_player_is", () => {
  const s = Senses.prime(Senses.create(), view({}, { pos: at(170 * DEG, 3) }).other, 0);
  const p = Senses.perceive(s, view({ yaw: 0 }, { pos: at(170 * DEG, 3) }), TWO, SENSING, 0, half);
  assert.equal(s.belief.kind, "sees");
  assert.ok(flatDist(p.other.pos, at(170 * DEG, 3)) < 1e-9);
});

test("the_senses_are_cheap", () => {
  const s = Senses.create(), f = Feet.create(), m = Mind.create(), rng = lcg(1);
  const t0 = performance.now();
  for (let i = 0; i < 6000; i++) {
    const now = i * 1000 / 60, v = view({ yaw: now / 3000 }, { pos: [Math.sin(now / 900) * 3, 0, Math.cos(now / 700) * 3] });
    if (i % 20 === 0) Senses.hear(s, { kind: "step", pos: v.other.pos, reach: 2, t: now, by: 1 }, { id: 2, pos: [0, 0, 0] }, SENSING, rng);
    Senses.steer(s, { goal: null, face: 0, attack: null }, Senses.perceive(s, v, i % 600 < 300 ? TWO : LEFT_LOST, SENSING, now, rng), m, now);
  }
  void f;
  const per = (performance.now() - t0) / 6000;
  assert.ok(per < 0.05, `${per.toFixed(4)} ms a frame`);
});
