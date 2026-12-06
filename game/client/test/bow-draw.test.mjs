// The bow, slice 1b (the draw seen): the string's pull as shown (eased back
// on a let-down, snapped forward on a loose) and the meter it fills; the
// pose, the same for either body (the bow arm straight along the look, the
// string hand at the string and back toward the jaw, the loose's kick, the
// next arrow fetched from the quiver); the bow drawn without its string;
// the streak along the path really flown; Render's ribbon layout.
import test from "node:test";
import assert from "node:assert/strict";
import { rig } from "../tools/record-strike-lines.mjs";
import { load } from "./load.mjs";

load(["bow.js"]);
const { Bow, Rig } = window;
const K = Bow.knobs({});
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const ROOT = { pos: [0, 0, 0], yaw: 0 };
const IDLE = { pull: 0, loosePull: 0, recoil: null, fetch: null, dropShare: 0.4, tremble: 0 };

test("the_new_knobs_and_their_defaults", () => {
  near(K.streakM, 0.4, 1e-12);
  assert.equal(K.streakMs, 40);
  assert.equal(K.letdownMs, 400);
  assert.equal(K.recoilMs, 250);
  assert.equal(K.trembleMs, 2000);
  near(Bow.knobs({ "shot.streak_mm": 250000 }).streakM, 0.25, 1e-12);
});

test("the_string_as_shown_follows_the_draw_eases_back_and_snaps_on_a_loose", () => {
  const st = Bow.showNew();
  assert.equal(Bow.meter(st), null);
  Bow.showStep(st, K, 0, 0.5, 1, true);
  assert.equal(st.pull, 0.5);
  assert.equal(Bow.meter(st), 0.5);
  // the pose eases on over 200 ms
  Bow.showStep(st, K, 100, 0.6, 1, true);
  near(st.w, 0.5, 1e-9);
  // at its most (a weak body's cap) it is held full: the tremble comes after shot.tremble_ms
  Bow.showStep(st, K, 200, 0.8, 0.8, true);
  assert.equal(st.fullAt, 200);
  assert.equal(Bow.phases(st, K, 2200).tremble, 0);
  near(Bow.phases(st, K, 2700).tremble, 0.5, 1e-9);
  // a let-down (no draw): eased forward, a full draw's over 400 ms
  Bow.showStep(st, K, 300, null, 1, true);
  near(st.pull, 0.8 - 0.25, 1e-9);
  assert.equal(st.fullAt, null);
  Bow.showStep(st, K, 1000, null, 1, true);
  assert.equal(st.pull, 0);
  assert.equal(Bow.meter(st), null);
  // a loose: at once
  Bow.showStep(st, K, 1100, 1, 1, true);
  Bow.loosed(st, 1100);
  assert.equal(st.pull, 0);
  assert.equal(st.loosePull, 1);
  const ph = Bow.phases(st, K, 1100 + 125);
  near(ph.recoil, 0.5, 1e-9);
  near(ph.fetch, 125 / 600, 1e-9);
  assert.equal(Bow.phases(st, K, 1100 + 600).fetch, null);
  // no bow: the pose eases off
  Bow.showStep(st, K, 1800, null, 1, false);
  assert.equal(st.w, 0);
});

test("the_line_the_bow_arm_reaches_along_and_the_nock_coming_back_to_the_anchor", () => {
  const A = [0.06, 1.5, -0.06], d = [0, 0, -1], S = [-0.2, 1.4, 0];
  const ln = Bow.line(A, d, S, 0.55, 0.07);
  near(dist(ln.grip, S), 0.55, 1e-9);
  near(dot(Bow.nockAt(ln, 0), d), dot(ln.grip, d) - 0.07, 1e-9);
  near(dist(Bow.nockAt(ln, 1), A), 0, 1e-9);
  near(dist(Bow.nockAt(ln, 0.5), Bow.nockAt(ln, 0)) + dist(Bow.nockAt(ln, 0.5), A), dist(Bow.nockAt(ln, 0), A), 1e-9);
  near(dot(ln.up, d), 0, 1e-12);
  assert.ok(ln.up[1] > 0.99);
  // out of reach: the nearest point ahead, never nearer the anchor than the brace
  const far = Bow.line(A, d, [-3, 1.4, 0], 0.55, 0.07);
  near(far.grip[2], -0.13, 1e-9);
});

test("the_loose_kicks_the_bow_hand_and_the_string_hand_fetches_the_next_arrow", () => {
  const ln = Bow.line([0.06, 1.5, -0.06], [0, 0, -1], [-0.2, 1.4, 0], 0.55, 0.07);
  const q = [0.1, 1.55, 0.2], side = [1, 0, 0];
  const at = (ph) => Bow.hands(ln, { ...IDLE, ...ph }, q, side, 0);
  // drawing: on the string, the arrow nocked
  const drawn = at({ pull: 1 });
  assert.equal(drawn.onString, true);
  assert.equal(drawn.arrow, "nock");
  near(dist(drawn.palm, ln.anchor), 0, 1e-9);
  // the kick: forward and down at its peak, settled at its end
  const peak = at({ recoil: 0.25, fetch: 0.1, loosePull: 1 }).grip;
  assert.ok(peak[2] < ln.grip[2] - 0.02 && peak[1] < ln.grip[1] - 0.04, `${peak}`);
  near(dist(at({ recoil: 0.999, fetch: 0.41, loosePull: 1 }).grip, ln.grip), 0, 1e-3);
  // the string hand: off the string, open, dropping back; then to the quiver; then back with the arrow
  const drop = at({ fetch: 0.2, loosePull: 1 });
  assert.equal(drop.onString, false);
  assert.equal(drop.arrow, null);
  assert.equal(drop.curl, 0);
  assert.ok(drop.palm[2] > ln.anchor[2], "behind the anchor");
  near(dist(at({ fetch: 0.7, loosePull: 1 }).palm, q), 0, 1e-9);
  const back = at({ fetch: 0.9, loosePull: 1 });
  assert.equal(back.arrow, "hand");
  near(dist(at({ fetch: 0.99999, loosePull: 1 }).palm, Bow.nockAt(ln, 0)), 0, 1e-3);
});

test("the_pose_puts_the_hands_where_the_draw_says_for_either_body_within_the_joints", () => {
  const brace = 0.07;
  for (const pitch of [-0.4, 0, 0.4, 0.9]) for (const pull of [0, 0.5, 1]) {
    const a = Rig.zero(rig), d = [0, Math.sin(pitch), -Math.cos(pitch)];
    const r = Bow.pose(rig, a, { ...IDLE, pull }, d, 0, brace);
    const m = Rig.matrices(rig, ROOT, a);
    const L = Bow.palmAt(rig, m, "left"), R = Bow.palmAt(rig, m, "right");
    // the bow hand nearly on its grip, the arm nearly straight
    assert.ok(dist(L, r.grip) < 0.05, `left ${pitch} ${pull}: ${dist(L, r.grip)}`);
    // the string hand within a few cm of its place on the line
    assert.ok(dist(R, r.palm) < 0.05, `right ${pitch} ${pull}: ${dist(R, r.palm)}`);
    // the string hand comes back toward the jaw with the draw
    if (pull === 1) assert.ok(dist(R, r.ln.anchor) < 0.05);
    // every joint within its limits
    for (const id of Object.keys(rig.joints)) rig.joints[id].dofs.forEach((q, i) => assert.ok(a[id][i] >= q.lo - 1e-9 && a[id][i] <= q.hi + 1e-9, `${id} ${i}`));
  }
  // the torso turns its bow side toward the look as the draw comes back, the head back by as much
  const a0 = Rig.zero(rig), a1 = Rig.zero(rig);
  Bow.pose(rig, a0, IDLE, [0, 0, -1], 0, brace);
  Bow.pose(rig, a1, { ...IDLE, pull: 1 }, [0, 0, -1], 0, brace);
  assert.equal(a0.torso[0], 0);
  assert.equal(a1.torso[0], -30);
  assert.equal(a1.neck[0] + a1.head[0], 30);
  // half on: half way from the pose it had
  const was = Rig.zero(rig), half = Rig.zero(rig), full = Rig.zero(rig);
  Bow.pose(rig, half, { ...IDLE, pull: 1 }, [0, 0, -1], 0, brace, 0.5);
  Bow.pose(rig, full, { ...IDLE, pull: 1 }, [0, 0, -1], 0, brace, 1);
  near(half.torso[0], (was.torso[0] + full.torso[0]) / 2, 1e-9);
  // the same look gives the same arms (one rule for both bodies)
  const b = Rig.zero(rig);
  Bow.pose(rig, b, { ...IDLE, pull: 1 }, [0, 0, -1], 0, brace, 1);
  assert.deepEqual(Array.from(b["upper-right-arm"]), Array.from(full["upper-right-arm"]));
  // the look turned: the pose turns with it (the grip off to that side)
  const t = Rig.zero(rig), r = Bow.pose(rig, t, IDLE, [-Math.sin(0.4), 0, -Math.cos(0.4)], 0, brace);
  assert.ok(r.grip[0] < -0.1, `${r.grip}`);
});

test("the_bow_drawn_without_its_string_its_handle_in_the_palm", () => {
  // the server's bow model, in brief: the string the column of least x
  const cells = [];
  for (let y = -40; y <= 35; y++) cells.push({ x: -4, y, z: 0, rgb: [206, 200, 182] });
  for (let y = -41; y <= 36; y++) cells.push({ x: y < -3 || y > -1 ? 0 : -1, y, z: 0, rgb: [112, 78, 48] });
  for (let y = -3; y <= -1; y++) cells.push({ x: 0, y, z: 0, rgb: [58, 44, 34] });
  const p = Bow.bowParts(cells, 3);
  assert.deepEqual(p.string, { x: -4, lo: -40, hi: 35 });
  assert.equal(p.keep.length, cells.length - 76);
  near(p.grip[0], -0.5, 1e-9);
  near(p.grip[1], -2, 1e-9);
  const m = Bow.bowMatrix([1, 1.5, -2], [0, 0, -1], [0, 1, 0], p.grip, 0.02);
  const h = Bow.cellAt(m, p.grip, 0.02);
  near(dist(h, [1, 1.5, -2]), 0, 1e-6);
  // the string behind the stave (toward the archer), the upper limb up
  const s = Bow.cellAt(m, [-4, -2, 0], 0.02), top = Bow.cellAt(m, [0, 35, 0], 0.02);
  near(s[2] - h[2], 0.07, 1e-6);
  assert.ok(top[1] > 2.1);
  // right-handed: the model not drawn inside out
  const det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
  near(det, 1, 1e-6);
});

test("the_streak_runs_back_along_the_path_flown_never_ahead", () => {
  // a lob's tail: down a curve; the streak 0.4 m back from the tail now
  const trail = [];
  for (let i = 0; i <= 40; i++) Bow.trailPush(trail, [0, 2 - 0.0005 * i * i, -0.05 * i], 0.5);
  const len = (t) => t.reduce((s, p, i) => (i ? s + dist(p, t[i - 1]) : 0), 0);
  assert.ok(len(trail) >= 0.5 && len(trail) < 0.6, `${len(trail)}`);
  const tail = trail[trail.length - 1];
  const g = Bow.streak(tail, trail, 0.4);
  near(g.reduce((s, x) => s + dist(x.a, x.b), 0), 0.4, 1e-9);
  assert.equal(g[0].ua, 0);
  near(g[g.length - 1].ub, 1, 1e-9);
  // every point on the path flown (behind the tail, the curve's own points)
  for (const x of g) assert.ok(x.a[2] >= tail[2] - 1e-9 && x.b[2] >= tail[2] - 1e-9);
  // and it bends with the lob: not one straight line
  const mid = g[Math.floor(g.length / 2)].a, end = g[g.length - 1].b;
  const chord = [end[0] - tail[0], end[1] - tail[1], end[2] - tail[2]], l = Math.hypot(...chord);
  const off = dist(mid, tail.map((c, k) => c + (chord[k] / l) * dist(mid, tail)));
  assert.ok(off > 1e-4, `${off}`);
  // a trail shorter than the streak: only what was flown
  assert.equal(Bow.streak([0, 1, 0], [[0, 1, 0.1], [0, 1, 0]], 0.4).length, 1);
  // fading back along it and out once stopped
  assert.equal(Bow.streakAlpha(1), 0);
  assert.ok(Bow.streakAlpha(0) > 0.5);
  assert.equal(Bow.streakAlpha(0, 1), 0);
});

test("a_ribbon_is_six_vertices_of_render_s_layout", () => {
  const out = new Float32Array(Bow.RIBBON_FLOATS * 12);
  let n = Bow.ribbon(out, 0, [0, 1, 2], [3, 4, 5], 0.01, 1.5, [1, 0, 0, 1], [0, 1, 0, 0.5]);
  assert.equal(n, 6);
  const v = (i) => Array.from(out.subarray(i * 14, i * 14 + 14));
  assert.deepEqual(v(0).slice(0, 10), [0, 1, 2, 3, 4, 5, 0, -1, 0.01, 1.5].map(Math.fround));
  assert.deepEqual(v(2).slice(6, 8), [1, 1]);
  assert.deepEqual(v(2).slice(10), [0, 1, 0, 0.5]);
  n = Bow.ribbon(out, n, [0, 0, 0], [1, 1, 1], 0.01, 1, [1, 1, 1, 1]);
  assert.equal(n, 12);
  // full: nothing more written
  assert.equal(Bow.ribbon(out, n, [0, 0, 0], [1, 1, 1], 0.01, 1, [1, 1, 1, 1]), 12);
});
