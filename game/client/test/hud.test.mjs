import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "hud.js"]);
const { Mat, Hud } = window;

const W = 800, H = 500;
// a camera at the origin looking down −z
const viewProj = Mat.multiply(Mat.perspective(Math.PI / 2, W / H, 0.05, 100), Mat.lookAt([0, 0, 0], [0, 0, -1], [0, 1, 0]));
const sample = (tip) => ({ base: [tip[0], tip[1] - 0.5, tip[2]], tip });

test("reticle_projects_the_tip_path", () => {
  const xs = [-1, -0.5, 0, 0.5, 1];
  const pts = Hud.reticle(xs.map((x) => sample([x, 0, -2])), viewProj, W, H);
  assert.equal(pts.length, xs.length);
  for (let i = 0; i < pts.length; i++) {
    assert.ok(Math.abs(pts[i].y - H / 2) < 1e-3, `point ${i} on the centre row: ${pts[i].y}`);
    if (i > 0) assert.ok(pts[i].x > pts[i - 1].x, `left to right at ${i}`);
  }
  assert.ok(Math.abs(pts[2].x - W / 2) < 1e-3, "the middle sample is at the centre");
  assert.ok(pts[0].x < W / 2 && pts[4].x > W / 2);
  // y up on screen is y down in pixels
  const [up] = Hud.reticle([sample([0, 1, -2])], viewProj, W, H);
  assert.ok(up.y < H / 2);
});

test("reticle_drops_points_behind_the_camera", () => {
  const pts = Hud.reticle([sample([0, 0, -2]), sample([0.3, 0, 2]), sample([0.5, 0, 0]), sample([1, 0, -3])], viewProj, W, H);
  assert.equal(pts.length, 2);
  assert.ok(pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  assert.deepEqual(Hud.reticle([], viewProj, W, H), []);
});

test("reticle points carry what the eyes see at their tips, when asked", () => {
  const pts = Hud.reticle([sample([-1, 0, -2]), sample([1, 0, -2]), sample([0, 0, 2])], viewProj, W, H, (tip) => (tip[0] < 0 ? 0 : 1));
  assert.deepEqual(pts.map((p) => p.see), [0, 1]);
  assert.ok(Hud.reticle([sample([-1, 0, -2])], viewProj, W, H).every((p) => !("see" in p)), "not asked: none");
});

test("project_puts_one_point_on_screen", () => {
  const p = Hud.project([0, 0, -2], viewProj, W, H);
  assert.ok(Math.abs(p.x - W / 2) < 1e-3 && Math.abs(p.y - H / 2) < 1e-3);
  assert.equal(Hud.project([0, 0, 2], viewProj, W, H), null, "behind the camera");
  const [same] = Hud.reticle([sample([0.4, 0.3, -2])], viewProj, W, H);
  assert.deepEqual(Hud.project([0.4, 0.3, -2], viewProj, W, H), same);
});

// A 2D context that records what is asked of it.
function recorder() {
  const calls = [];
  const ctx = new Proxy({ calls }, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === "measureText") return (t) => ({ width: t.length * 7 });
      return (...args) => calls.push([key, ...args]);
    },
    set(target, key, value) { calls.push([`=${String(key)}`, value]); return true; },
  });
  return ctx;
}
const path = [{ x: 100, y: 200 }, { x: 200, y: 210 }, { x: 300, y: 200 }];

test("reticle_out_of_reach_is_dimmed_and_dashed", () => {
  const ctx = recorder();
  Hud.draw(ctx, { width: W, height: H, points: path, lines: [], reach: false, contact: null });
  const dashes = ctx.calls.filter((c) => c[0] === "setLineDash").map((c) => c[1]);
  assert.ok(dashes.some((d) => d.length > 0), "dashed");
  const alphas = ctx.calls.filter((c) => c[0] === "=globalAlpha").map((c) => c[1]);
  assert.ok(alphas.some((a) => a < 1), "dimmed");
  // nothing is marked: a ring only where the path is (none at a contact)
  assert.ok(!ctx.calls.some((c) => c[0] === "arc" && c[3] > 2 && c[1] !== W / 2), "no contact ring");
});

test("reticle_in_reach_is_solid_and_marks_the_contact", () => {
  const ctx = recorder();
  Hud.draw(ctx, { width: W, height: H, points: path, lines: [], reach: true, contact: { x: 180, y: 205 } });
  const dashes = ctx.calls.filter((c) => c[0] === "setLineDash").map((c) => c[1]);
  assert.ok(dashes.every((d) => d.length === 0), "solid");
  const alphas = ctx.calls.filter((c) => c[0] === "=globalAlpha").map((c) => c[1]);
  assert.ok(alphas.every((a) => a === 1), "full strength");
  assert.ok(ctx.calls.some((c) => c[0] === "arc" && c[1] === 180 && c[2] === 205 && c[3] > 2), "a ring at the contact");
});

// part ids in anatomy::PARTS order
const NAMES = [
  "head", "neck", "torso", "hips", "upper-left-arm", "lower-left-arm", "left-hand", "left-fingers",
  "upper-right-arm", "lower-right-arm", "right-hand", "right-fingers", "left-leg", "left-foot", "right-leg", "right-foot",
];
const ALL_PARTS = 0xffff, ALL_CAPS = 0x3f;
const GRASP_LEFT = 0, GRASP_RIGHT = 1, STAND_LEFT = 2, STAND_RIGHT = 3, CONSCIOUS = 4, ALIVE = 5;
const without = (bits, ...ix) => ix.reduce((b, i) => b & ~(1 << i), bits);

test("conditions_name_what_is_lost", () => {
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES), []);
  // one arm injury: the capability, and the highest part that does not work
  assert.deepEqual(Hud.conditions(without(ALL_PARTS, 5, 6, 7), without(ALL_CAPS, GRASP_LEFT), NAMES),
    ["cannot grasp (left)", "left forearm disabled"]);
  assert.deepEqual(Hud.conditions(without(ALL_PARTS, 4, 5, 6, 7), without(ALL_CAPS, GRASP_LEFT), NAMES),
    ["cannot grasp (left)", "left upper arm disabled"]);
  assert.deepEqual(Hud.conditions(without(ALL_PARTS, 13), without(ALL_CAPS, STAND_LEFT), NAMES),
    ["cannot stand (left)", "left foot disabled"]);
  // trunk and head parts are damaged, never useless, on a living body
  const trunk = Hud.conditions(without(ALL_PARTS, 0, 2, 3), ALL_CAPS, NAMES);
  assert.deepEqual(trunk, ["head damaged", "torso damaged", "hips damaged"]);
  assert.ok(!trunk.some((l) => /useless|disabled/.test(l)));
  // dead says it all
  assert.deepEqual(Hud.conditions(ALL_PARTS, without(ALL_CAPS, ALIVE), NAMES), ["dead"]);
  assert.deepEqual(Hud.conditions(without(ALL_PARTS, 0, 1, 4), without(ALL_CAPS, ALIVE, CONSCIOUS), NAMES), ["dead"]);
  // unconscious first, then what it cannot do, then where
  assert.deepEqual(Hud.conditions(without(ALL_PARTS, 14), without(ALL_CAPS, STAND_RIGHT, CONSCIOUS), NAMES),
    ["unconscious", "cannot stand (right)", "right leg disabled"]);
});

test("conditions_are_at_most_nine_lines", () => {
  // everything but life: 1 + 4 capabilities + 4 limbs + 4 trunk parts = 13 lines
  const all = Hud.conditions(0, 1 << ALIVE, NAMES);
  assert.equal(all.length, 9);
  assert.deepEqual(all, [
    "unconscious", "cannot grasp (left)", "cannot grasp (right)", "cannot stand (left)", "cannot stand (right)",
    "left upper arm disabled", "right upper arm disabled", "left leg disabled", "…",
  ]);
  // exactly nine stay whole
  const nine = Hud.conditions(without(ALL_PARTS, 4, 8, 12, 14), without(ALL_CAPS, CONSCIOUS, GRASP_LEFT, GRASP_RIGHT, STAND_LEFT, STAND_RIGHT), NAMES);
  assert.equal(nine.length, 9);
  assert.equal(nine[8], "right leg disabled");
});

// -- the charge --------------------------------------------------------------

const centreArcs = (ctx) => ctx.calls.filter((c) => c[0] === "arc" && c[1] === W / 2 && c[2] === H / 2 && c[3] > 3);
const widths = (ctx) => ctx.calls.filter((c) => c[0] === "=lineWidth").map((c) => c[1]);

test("charge_looks_thicker_and_brighter_and_full_at_one", () => {
  assert.equal(Hud.chargeLook(null), null, "nothing held");
  const looks = [0, 0.25, 0.5, 0.75, 1].map(Hud.chargeLook);
  for (let i = 1; i < looks.length; i++) {
    assert.ok(looks[i].width > looks[i - 1].width, `thicker at ${i}`);
    assert.ok(looks[i].glow > looks[i - 1].glow, `brighter at ${i}`);
  }
  assert.equal(looks[0].width, 1.5, "uncharged is the plain reticle");
  assert.deepEqual(looks.map((l) => l.full), [false, false, false, false, true]);
  assert.deepEqual(Hud.chargeLook(3), looks[4], "held to 1");
  assert.deepEqual(Hud.chargeLook(-1), looks[0], "held to 0");
});

test("a_held_attack_draws_its_charge_round_the_centre", () => {
  const plain = recorder();
  Hud.draw(plain, { width: W, height: H, points: path, lines: [], reach: true, contact: null });
  assert.equal(centreArcs(plain).length, 0, "no meter when nothing is held");
  const half = recorder();
  Hud.draw(half, { width: W, height: H, points: path, lines: [], reach: true, contact: null, charge: 0.5 });
  const meter = centreArcs(half);
  assert.ok(meter.length > 0, "a meter round the centre");
  const sweep = Math.max(...meter.map((c) => c[5] - c[4]));
  assert.ok(Math.abs(sweep - Math.PI) < 1e-9, `half a turn: ${sweep}`);
  assert.ok(Math.max(...widths(half)) > Math.max(...widths(plain)), "the path is thicker");
  const full = recorder();
  Hud.draw(full, { width: W, height: H, points: path, lines: [], reach: true, contact: null, charge: 1 });
  const rings = centreArcs(full);
  assert.ok(rings.some((c) => Math.abs(c[5] - c[4] - 2 * Math.PI) < 1e-9), "a whole ring when full");
  assert.ok(new Set(rings.map((c) => c[3])).size >= 2, "and a second ring round it");
  // with no path (a stab's reticle may be a ring), the meter still shows
  const alone = recorder();
  Hud.draw(alone, { width: W, height: H, points: [], lines: [], reach: false, contact: null, charge: 0.3 });
  assert.ok(centreArcs(alone).length > 0);
});

// (blood, slice 2, the owner) a ring like the charge's shows the wrap's time
test("a_wrap_draws_its_progress_round_the_centre", () => {
  assert.equal(Hud.wrapLook(null), null, "not wrapping");
  assert.equal(Hud.wrapLook(2).glow, 1, "held to 1");
  assert.equal(Hud.wrapLook(1).full, false, "no halo: a done wrap is not held");
  const quarter = recorder();
  Hud.draw(quarter, { width: W, height: H, points: [], lines: [], reach: false, contact: null, wrap: 0.25 });
  const sweep = Math.max(...centreArcs(quarter).map((c) => c[5] - c[4]));
  assert.ok(Math.abs(sweep - Math.PI / 2) < 1e-9, `a quarter turn: ${sweep}`);
  const none = recorder();
  Hud.draw(none, { width: W, height: H, points: [], lines: [], reach: false, contact: null, wrap: null });
  assert.equal(centreArcs(none).length, 0, "no ring when not wrapping");
});

// -- the overhead view ---------------------------------------------------------

test("the view's name shows for 1.5 s after a change", () => {
  assert.equal(Hud.viewLabel("first", null, 5000), null, "never changed (the page's load): nothing");
  assert.equal(Hud.viewLabel("over", 1000, 1000), "overhead");
  assert.equal(Hud.viewLabel("over", 1000, 2499), "overhead");
  assert.equal(Hud.viewLabel("over", 1000, 2500), null, "gone at 1.5 s");
  assert.equal(Hud.viewLabel("third", 1000, 1200), "third person");
  assert.equal(Hud.viewLabel("first", 1000, 1200), "first person");
  // drawn top centre
  const ctx = recorder();
  Hud.draw(ctx, { width: W, height: H, points: [], lines: [], reach: false, contact: null, label: "overhead" });
  const text = ctx.calls.find((c) => c[0] === "fillText" && c[1] === "overhead");
  assert.ok(text, "the name is drawn");
  assert.ok(Math.abs(text[2] + ("overhead".length * 7) / 2 - W / 2) < 1e-9, "centred");
  assert.ok(text[3] < H / 4, "at the top");
  const none = recorder();
  Hud.draw(none, { width: W, height: H, points: [], lines: [], reach: false, contact: null });
  assert.ok(!none.calls.some((c) => c[0] === "fillText"), "no name, no text");
});

test("in overhead the centre reticle is not drawn and the path is", () => {
  const ctx = recorder();
  Hud.draw(ctx, { width: W, height: H, points: path, lines: [], reach: true, contact: { x: 180, y: 205 }, view: "over" });
  assert.equal(ctx.calls.filter((c) => c[0] === "arc" && c[1] === W / 2 && c[2] === H / 2).length, 0, "no centre dot");
  assert.ok(!ctx.calls.some((c) => c[0] === "arc" && c[1] === 180 && c[2] === 205), "no contact mark");
  const to = ctx.calls.filter((c) => c[0] === "lineTo").map((c) => [c[1], c[2]]);
  assert.deepEqual(to, [[200, 210], [300, 200]], "the path");
  assert.ok(ctx.calls.some((c) => c[0] === "moveTo" && c[1] === 100 && c[2] === 200));
  // a held charge rings the cursor, not the centre
  const held = recorder();
  Hud.draw(held, { width: W, height: H, points: path, lines: [], reach: true, contact: null, view: "over", charge: 0.5, cursor: { x: 420, y: 130 } });
  assert.equal(centreArcs(held).length, 0, "nothing at the centre");
  assert.ok(held.calls.some((c) => c[0] === "arc" && c[1] === 420 && c[2] === 130 && c[3] > 3), "the meter at the cursor");
  // the cursor not known: the meter at the centre
  const lost = recorder();
  Hud.draw(lost, { width: W, height: H, points: path, lines: [], reach: true, contact: null, view: "over", charge: 0.5, cursor: null });
  assert.ok(centreArcs(lost).length > 0, "the meter at the centre");
  // a blunt head's disc is kept
  const mace = recorder();
  Hud.draw(mace, { width: W, height: H, points: path, lines: [], reach: true, contact: null, view: "over", head: { x: 300, y: 200, r: 6 } });
  assert.ok(mace.calls.some((c) => c[0] === "arc" && c[1] === 300 && c[2] === 200 && c[3] === 6), "the head's disc");
  // first person is as before: the dot and the contact
  const first = recorder();
  Hud.draw(first, { width: W, height: H, points: path, lines: [], reach: true, contact: { x: 180, y: 205 }, view: "first" });
  assert.ok(first.calls.some((c) => c[0] === "arc" && c[1] === W / 2 && c[2] === H / 2));
  assert.ok(first.calls.some((c) => c[0] === "arc" && c[1] === 180 && c[2] === 205));
});

test("the path is dim without contact", () => {
  const ctx = recorder();
  Hud.draw(ctx, { width: W, height: H, points: path, lines: [], reach: false, contact: null, view: "over" });
  const alphas = ctx.calls.filter((c) => c[0] === "=globalAlpha").map((c) => c[1]);
  assert.ok(alphas.some((a) => a < 1), "dimmed");
  assert.ok(ctx.calls.some((c) => c[0] === "setLineDash" && c[1].length > 0), "dashed");
  assert.ok(ctx.calls.some((c) => c[0] === "lineTo"), "still drawn");
  const lit = recorder();
  Hud.draw(lit, { width: W, height: H, points: path, lines: [], reach: true, contact: null, view: "over" });
  assert.ok(lit.calls.filter((c) => c[0] === "=globalAlpha").every((c) => c[1] === 1), "full strength with contact");
});

test("conditions name each eye that does not see, first; both lost is blind", () => {
  const fine = { left: "fine", right: "fine" };
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES, [], fine), []);
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES, [], undefined), [], "no eyes given: none said");
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES, [], { left: "lost", right: "fine" }), ["left eye lost"]);
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES, [], { left: "shut", right: "fine" }), ["left eye shut"]);
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES, [], { left: "fine", right: "lost" }), ["right eye lost"]);
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES, [], { left: "fine", right: "shut" }), ["right eye shut"]);
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES, [], { left: "lost", right: "lost" }), ["blind"]);
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES, [], { left: "shut", right: "shut" }), ["left eye shut", "right eye shut"]);
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES, [], { left: "lost", right: "shut" }), ["left eye lost", "right eye shut"]);
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES, [], { left: "shut", right: "lost" }), ["left eye shut", "right eye lost"]);
  // first, after "unconscious", before what it cannot do
  assert.deepEqual(Hud.conditions(ALL_PARTS, without(ALL_CAPS, CONSCIOUS, GRASP_LEFT), NAMES, [], { left: "lost", right: "lost" }),
    ["unconscious", "blind", "cannot grasp (left)"]);
  assert.deepEqual(Hud.conditions(without(ALL_PARTS, 0), ALL_CAPS, NAMES, [], { left: "fine", right: "shut" }), ["right eye shut", "head damaged"]);
  // a dead body still says only that
  assert.deepEqual(Hud.conditions(ALL_PARTS, without(ALL_CAPS, ALIVE), NAMES, [], { left: "lost", right: "shut" }), ["dead"]);
});

test("the path, its contact ring and its head fade where the eyes do not see", () => {
  // all seeing: drawn exactly as without `see`
  const plain = recorder(), seen = recorder();
  Hud.draw(plain, { width: W, height: H, points: path, lines: [], reach: true, contact: { x: 180, y: 205 } });
  Hud.draw(seen, { width: W, height: H, points: path.map((p) => ({ ...p, see: 1 })), lines: [], reach: true, contact: { x: 180, y: 205, see: 1 } });
  assert.deepEqual(seen.calls, plain.calls);
  // nothing seen: no path and no ring (the centre dot stays)
  const none = recorder();
  Hud.draw(none, { width: W, height: H, points: path.map((p) => ({ ...p, see: 0 })), lines: [], reach: true, contact: { x: 180, y: 205, see: 0 } });
  assert.ok(!none.calls.some((c) => c[0] === "lineTo"), "no path");
  assert.ok(!none.calls.some((c) => c[0] === "arc" && c[1] === 180), "no contact ring");
  assert.ok(none.calls.some((c) => c[0] === "arc" && c[1] === W / 2 && c[2] === H / 2), "the centre dot");
  // half seen: the seen segment drawn at full strength, the unseen one not at all
  const half = recorder();
  Hud.draw(half, { width: W, height: H, points: [{ x: 100, y: 200, see: 1 }, { x: 200, y: 210, see: 1 }, { x: 300, y: 200, see: 0 }], lines: [], reach: true, contact: null });
  const segs = half.calls.filter((c) => c[0] === "lineTo").map((c) => c[1]);
  assert.deepEqual(segs, [200], "only the segment to x 200");
  const alphas = half.calls.filter((c) => c[0] === "=globalAlpha").map((c) => c[1]);
  assert.ok(alphas.every((a) => a === 0 || a === 1), `alphas ${alphas}`);
});

test("a path half in the murk draws its seen parts as a seen path does", () => {
  // the head disc, seen, is drawn call for call as on a path seen whole
  const head = { x: 300, y: 200, r: 9 };
  const discOf = (calls) => {
    const i = calls.findIndex((c) => c[0] === "arc" && c[1] === head.x && c[2] === head.y);
    return i < 0 ? null : calls.slice(i - 1, i + 6);
  };
  const whole = recorder(), part = recorder();
  Hud.draw(whole, { width: W, height: H, points: path, lines: [], reach: true, contact: null, head });
  Hud.draw(part, { width: W, height: H, points: [{ ...path[0], see: 0 }, { ...path[1], see: 1 }, { ...path[2], see: 1 }], lines: [], reach: true, contact: null, head: { ...head, see: 1 } });
  assert.ok(discOf(whole.calls), "a disc on the seen path");
  assert.deepEqual(discOf(part.calls), discOf(whole.calls));
  // its seen segment is stroked as the whole path is: outline, then line, same widths and colours
  const strokes = (calls) => calls.filter((c) => c[0] === "=strokeStyle" || c[0] === "=lineWidth").slice(0, 4);
  assert.deepEqual(strokes(part.calls), strokes(whole.calls));
  const segs = part.calls.filter((c) => c[0] === "lineTo").map((c) => c[1]);
  assert.deepEqual(segs, [300], "only the segment seen at both ends");
  // too close, half seen: the words at the seen end, as on a path seen whole
  const words = (calls) => calls.filter((c) => c[0] === "fillText" && /close/i.test(c[1]));
  const closeWhole = recorder(), closePart = recorder();
  Hud.draw(closeWhole, { width: W, height: H, points: path, lines: [], reach: true, contact: null, close: true });
  Hud.draw(closePart, { width: W, height: H, points: [{ ...path[0], see: 0 }, { ...path[1], see: 1 }, { ...path[2], see: 1 }], lines: [], reach: true, contact: null, close: true });
  assert.equal(words(closeWhole.calls).length, 1);
  assert.deepEqual(words(closePart.calls), words(closeWhole.calls));
});

test("notice shows its text for LABEL_MS after since", () => {
  assert.equal(Hud.notice("hello", 1000, 1000), "hello");
  assert.equal(Hud.notice("hello", 1000, 2499), "hello");
  assert.equal(Hud.notice("hello", 1000, 2500), null);
});

test("a null screen draws as no screen", () => {
  const base = { width: W, height: H, points: path, lines: [], reach: true, contact: null };
  const a = recorder(), b = recorder();
  Hud.draw(a, base);
  Hud.draw(b, { ...base, screen: null });
  assert.deepEqual(b.calls, a.calls);
});

test("the death screen dims the world and writes the cause", () => {
  const ctx = recorder();
  const screen = { title: "YOU DIED", sub: "Decapitated by a sword", hint: "press R", dim: 0.55, murk: false };
  Hud.draw(ctx, { width: W, height: H, points: null, lines: [], reach: false, contact: null, screen });
  const fills = ctx.calls.filter((c) => c[0] === "fillRect");
  assert.deepEqual(fills[0], ["fillRect", 0, 0, W, H]);
  const at = ctx.calls.findIndex((c) => c[0] === "fillRect");
  assert.deepEqual(ctx.calls[at - 1], ["=fillStyle", "rgba(0,0,0,0.55)"]);
  assert.ok(ctx.calls.slice(0, at).every((c) => ["clearRect", "=lineJoin", "=lineCap", "=fillStyle"].includes(c[0])), "nothing is drawn before it");
  for (const text of ["YOU DIED", "Decapitated by a sword", "press R"]) {
    assert.equal(ctx.calls.filter((c) => c[0] === "fillText" && c[1] === text).length, 1, text);
  }
  const title = ctx.calls.find((c) => c[0] === "fillText" && c[1] === "YOU DIED");
  assert.equal(title[3], H * 0.42);
  const last = ctx.calls.map((c) => c[0]).lastIndexOf("fillText");
  assert.equal(ctx.calls[last][1], "press R", "text comes after everything else");
});

test("an unconscious screen draws no dim", () => {
  const ctx = recorder();
  Hud.draw(ctx, { width: W, height: H, points: null, lines: [], reach: false, contact: null, screen: { title: "UNCONSCIOUS — press R", sub: "", hint: "", dim: 0, murk: true } });
  assert.ok(!ctx.calls.some((c) => c[0] === "fillRect" && c[3] === H));
  assert.equal(ctx.calls.filter((c) => c[0] === "fillText").length, 1);
});

test("notice with no since is null", () => {
  assert.equal(Hud.notice("hello", null, 0), null);
  assert.equal(Hud.notice("hello", undefined, 0), null);
});

test("the death screen's text shrinks to fit the canvas", () => {
  const sized = (w, text) => {
    const calls = [];
    let font = "";
    const ctx = new Proxy({}, {
      get(_, key) {
        if (key === "measureText") return (t) => ({ width: 0.6 * Number(/(\d+(?:\.\d+)?)px/.exec(font)[1]) * t.length });
        return (...a) => calls.push([key, ...a, font]);
      },
      set(_, key, v) { if (key === "font") font = v; return true; },
    });
    Hud.draw(ctx, { width: w, height: 600, points: null, lines: [], reach: false, contact: null, screen: { title: text, sub: "", hint: "", dim: 0, murk: true } });
    const f = calls.find((c) => c[0] === "fillText").at(-1);
    return Number(/(\d+(?:\.\d+)?)px/.exec(f)[1]);
  };
  const title = "UNCONSCIOUS — press R";
  for (const w of [375, 800]) assert.ok(0.6 * sized(w, title) * title.length <= w - 32 + 1e-9, `fits ${w}`);
  assert.equal(sized(1600, "YOU DIED"), 96);
});

test("slot shows the view's name or the notice, the later of the two", () => {
  // only the view changed
  assert.equal(Hud.slot("third", 1000, null, 1200), "third person");
  // only the notice
  assert.equal(Hud.slot("first", null, { text: "CLONE DEAD", since: 1000 }, 1200), "CLONE DEAD");
  // both showing: the later wins
  assert.equal(Hud.slot("third", 1000, { text: "CLONE DEAD", since: 1100 }, 1200), "CLONE DEAD");
  assert.equal(Hud.slot("third", 1100, { text: "CLONE DEAD", since: 1000 }, 1200), "third person");
  // the later one gone: the earlier still shows for its own time
  assert.equal(Hud.slot("third", 1000, { text: "CLONE DEAD", since: 500 }, 2100), "third person");
  // the notice's time over
  assert.equal(Hud.slot("third", null, { text: "CLONE DEAD", since: 1000 }, 2500), null);
  assert.equal(Hud.slot("third", null, null, 0), null);
});

test("a swap hint that offers nothing has no ring", () => {
  const arcs = (ctx) => ctx.calls.filter((c) => c[0] === "arc").length;
  const texts = (ctx) => ctx.calls.filter((c) => c[0] === "fillText").map((c) => c[1]);
  const offered = recorder(), named = recorder(), none = recorder();
  Hud.draw(none, { width: W, height: H, points: [], lines: [], reach: false, contact: null });
  Hud.draw(offered, { width: W, height: H, points: [], lines: [], reach: false, contact: null, swap: { text: "hold E: take the sword", progress: 0.5 } });
  Hud.draw(named, { width: W, height: H, points: [], lines: [], reach: false, contact: null, swap: { text: "the spear needs both hands", progress: 0, ring: false } });
  assert.equal(arcs(offered) - arcs(none), 2, "the ring and its fill");
  assert.equal(arcs(named) - arcs(none), 0, "no ring");
  assert.ok(texts(named).includes("the spear needs both hands"));
});

// -- the testing bars (stage 3C, wind.show) ------------------------------------

test("two_bars_with_a_capacity_mark", () => {
  const player = { wind: 640, capacity: 1000 }, clone = { wind: 250, capacity: 870 };
  const bars = Hud.windBars({ player, clone }, { width: W, height: H });
  assert.equal(bars.length, 2);
  const [you, it] = bars;
  assert.deepEqual([you.fill, you.mark, it.fill, it.mark], [0.64, 1, 0.25, 0.87]);
  assert.ok(you.y > it.y, "the player's lowest");
  for (const b of bars) {
    assert.ok(b.x >= 0 && b.x + b.w <= W && b.y >= 0 && b.y + b.h <= H, "on the canvas");
    assert.ok(b.w > 0 && b.h > 0);
  }
  // out-of-range figures held to the bar
  const [odd] = Hud.windBars({ player: { wind: -5, capacity: 1500 } }, { width: W, height: H });
  assert.deepEqual([odd.fill, odd.mark], [0, 1]);
  // drawn: a backing, a fill as long as the wind, a mark at the capacity
  const ctx = recorder();
  Hud.draw(ctx, { width: W, height: H, points: [], lines: [], reach: false, contact: null, wind: { player, clone } });
  const rects = ctx.calls.filter((c) => c[0] === "fillRect");
  assert.ok(rects.some((c) => c[1] === you.x && c[2] === you.y && Math.abs(c[3] - you.w * 0.64) < 1e-9), "the player's fill");
  assert.ok(rects.some((c) => c[1] === it.x && c[2] === it.y && Math.abs(c[3] - it.w * 0.25) < 1e-9), "the clone's fill");
  assert.ok(rects.some((c) => Math.abs(c[1] + 1 - (it.x + it.w * 0.87)) < 1e-9), "the clone's capacity mark");
});

test("no_wind_field_draws_no_bar", () => {
  const ctx = recorder();
  Hud.draw(ctx, { width: W, height: H, points: [], lines: [], reach: false, contact: null });
  assert.equal(ctx.calls.filter((c) => c[0] === "fillRect").length, 0);
  const off = recorder();
  Hud.draw(off, { width: W, height: H, points: [], lines: [], reach: false, contact: null, wind: undefined });
  assert.equal(off.calls.filter((c) => c[0] === "fillRect").length, 0);
  assert.deepEqual(Hud.windBars({}, { width: W, height: H }), []);
});

// -- two hands (3D-1 Task 7): the swap line --------------------------------------

test("the_hint_offers_e_and_e_plus_click", () => {
  const texts = (ctx) => ctx.calls.filter((c) => c[0] === "fillText").map((c) => c[1]);
  // a weapon in reach: both ways named, with the ring of E held
  const offer = Hud.swapBox({ offer: { text: "hold E, or E + click for a hand: take the dagger", take: true }, progress: 0.25 });
  assert.match(offer.text, /hold E/);
  assert.match(offer.text, /E \+ click/);
  assert.equal(offer.ring, true);
  assert.equal(offer.progress, 0.25);
  // nothing in reach, E held and a hand holding something: E + click puts it down
  for (const near of [true, false]) {
    const put = Hud.swapBox({ offer: null, put: { near } });
    assert.match(put.text, /E \+ (left|right) click|E \+ click/);
    assert.match(put.text, /put/);
    assert.match(put.text, near ? /rack/ : /feet/);
    assert.equal(put.ring, false, "nothing fills: it happens on the click");
    const ctx = recorder();
    Hud.draw(ctx, { width: W, height: H, points: [], lines: [], reach: false, contact: null, swap: put });
    assert.ok(texts(ctx).includes(put.text));
  }
  // a weapon that cannot be taken: named, no ring
  assert.equal(Hud.swapBox({ offer: { text: "the spear needs both hands", take: false } }).ring, false);
  // nothing at all: no line
  assert.equal(Hud.swapBox({ offer: null }), null);
});

test("a_put_refusal_shows_on_the_swap_line", () => {
  const texts = (ctx) => ctx.calls.filter((c) => c[0] === "fillText").map((c) => c[1]);
  for (const error of ["put: hand 0 holds nothing", "swap: the other hand is not free"]) {
    const box = Hud.swapBox({ offer: null, error });
    assert.equal(box.error, error);
    const ctx = recorder();
    Hud.draw(ctx, { width: W, height: H, points: [], lines: [], reach: false, contact: null, swap: box });
    assert.ok(texts(ctx).includes(error), error);
  }
});

// -- materials and weight (stage 3D-2, Task 3): the hint's weight ------------------

test("a_hint_with_a_weight_is_drawn_as_given", () => {
  const texts = (ctx) => ctx.calls.filter((c) => c[0] === "fillText").map((c) => c[1]);
  // the longest hint, the morning star's, and the gloves': drawn whole, on one line
  for (const text of ["hold E, or E + click for a hand: take the morning star (1.62 kg)", "hold E, or E + click for a hand: take the gloves (0.57 kg the pair)"]) {
    const box = Hud.swapBox({ offer: { text, take: true }, progress: 0.5 });
    assert.equal(box.text, text);
    const ctx = recorder();
    Hud.draw(ctx, { width: W, height: H, points: [], lines: [], reach: false, contact: null, swap: box });
    assert.deepEqual(texts(ctx), [text]);
  }
});
