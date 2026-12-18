// The sound project, slice 2: a blow's facts from what reached the browser
// (the tissue tally, the part's state before, momentum), the cry and the
// effort of a body's voice, and the `voice` description.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "sound-events.js"]);
const { SoundEvents: S } = window;

const SKIN = 0, FAT = 1, MUSCLE = 2, BONE = 3, NERVE = 4, HEART = 6, ARMOR = 9, EYE = 10;
const vox = (part, x, y, z, tissue, state = 0) => ({ part, x, y, z, tissue, state });

test("the tally: removals by the tissue they had, crushes, and pieces taken back out", () => {
  const t = S.tally();
  const had = [vox(12, 0, 0, 0, SKIN), vox(12, 1, 0, 0, FAT), vox(12, 2, 0, 0, MUSCLE), vox(12, 3, 0, 0, BONE),
    vox(12, 4, 0, 0, NERVE), vox(0, 0, 0, 0, HEART), vox(0, 1, 0, 0, EYE), vox(0, 2, 0, 0, ARMOR)];
  for (const v of had) S.noteChange(t, v, { ...v, removed: true });
  // crushed: a voxel kept, its state now crushed
  S.noteChange(t, vox(12, 0, 1, 0, BONE), { part: 12, x: 0, y: 1, z: 0, removed: false, tissue: BONE, state: 1 });
  S.noteChange(t, vox(12, 0, 2, 0, MUSCLE), { part: 12, x: 0, y: 2, z: 0, removed: false, tissue: MUSCLE, state: 1 });
  // not the tally's: already crushed, a voxel it did not have, a bruise
  S.noteChange(t, vox(12, 0, 3, 0, MUSCLE, 1), { part: 12, x: 0, y: 3, z: 0, removed: false, tissue: MUSCLE, state: 1 });
  S.noteChange(t, null, { part: 12, x: 9, y: 9, z: 9, removed: true });
  S.noteChange(t, vox(12, 0, 4, 0, SKIN), { part: 12, x: 0, y: 4, z: 0, removed: false, tissue: SKIN, state: 0 });
  let r = S.tissueOf(t);
  assert.deepEqual(r.tissue, { skin: 1, fat: 1, muscle: 1, bone: 1, nerve: 1, organ: 2, armor: 1, crushed: 2, crushedBone: 1, removed: 8 });
  assert.equal(r.part, 12, "the part struck most");
  assert.equal(r.piecePart, null);
  // a piece cut loose: its voxels put into the piece came off whole
  const p = S.tally();
  for (let y = 0; y < 5; y++) S.noteChange(p, vox(12, 0, y, 0, y === 2 ? BONE : MUSCLE), { part: 12, x: 0, y, z: 0, removed: true });
  for (let y = 3; y < 5; y++) S.notePiece(p, { part: 12, x: 0, y, z: 0, removed: false, tissue: MUSCLE, state: 0 });
  S.notePiece(p, { part: 13, x: 0, y: 0, z: 0, removed: false, tissue: SKIN, state: 0 });
  S.notePiece(p, { part: 13, x: 0, y: 0, z: 0, removed: true }); // (a removal: not a piece's voxel)
  r = S.tissueOf(p);
  assert.equal(r.tissue.removed, 3, "only the blade's");
  assert.equal(r.tissue.bone, 1);
  assert.equal(p.pieceVoxels, 3);
  assert.equal(r.piecePart, 12);
  assert.equal(S.tissueOf(S.tally()).part, null, "nothing struck: no part");
});

// A limb: 5 layers (y 0..4) of 3×3, bone in the middle column.
function limb(part = 12) {
  const out = [];
  for (let y = 0; y < 5; y++) for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) out.push(vox(part, x, y, z, x === 0 && z === 0 ? BONE : MUSCLE));
  return out;
}
const without = (list, gone) => list.filter((v) => !gone(v));
const stateOf = (now, whole) => S.partState(S.census(now, [12]).get(12), S.peakOf(S.peakOf(null, S.census(whole, [12]).get(12)), S.census(now, [12]).get(12)));

test("the census: counts, cross-sections, bone laid open across the limb", () => {
  const whole = limb(), c = S.census(whole, [12, 0]);
  assert.equal(c.get(12).all, 45);
  assert.equal(c.get(12).bone, 5);
  assert.deepEqual(c.get(12).layers.get(2), [9, 1]);
  assert.equal(c.get(12).boneOpen, false, "covered across; its ends (along y) do not count");
  assert.equal(c.get(0).all, 0);
  const map = new Map(whole.map((v, i) => [i, v]));
  assert.equal(S.census(map, [12]).get(12).all, 45, "a voxel set's Map");
  const opened = without(whole, (v) => v.y === 2 && v.x === 1 && v.z === 0);
  assert.equal(S.census(opened, [12]).get(12).boneOpen, true);
});

test("the part's state before a blow: intact, opened, to the bone, nearly through", () => {
  const whole = limb();
  assert.equal(stateOf(whole, whole).state, "intact");
  // a nick off the surface of one cross-section: 2 of 9
  const nick = without(whole, (v) => v.y === 2 && v.x === 1 && v.z !== 0);
  const s1 = stateOf(nick, whole);
  assert.equal(s1.state, "opened");
  assert.ok(Math.abs(s1.worst - 2 / 9) < 1e-9);
  // flesh gone beside the bone: laid open
  assert.equal(stateOf(without(whole, (v) => v.y === 2 && v.x === 1), whole).state, "bone");
  // bone cut, a third of the section gone
  const boneCut = without(whole, (v) => v.y === 2 && v.x >= 0 && v.z === 0);
  const s3 = stateOf(boneCut, whole);
  assert.equal(s3.boneCut, true);
  assert.equal(s3.state, "bone");
  // most of a cross-section gone
  assert.equal(stateOf(without(whole, (v) => v.y === 2 && v.x >= 0), whole).state, "nearly");
  assert.equal(stateOf(without(whole, (v) => v.y === 2 && !(v.x === -1 && v.z === -1)), whole).state, "nearly");
  // crushed: opened
  const crushed = whole.map((v) => (v.y < 1 ? { ...v, state: 1 } : v));
  assert.equal(stateOf(crushed, whole).state, "opened");
  // the peak keeps the most seen, a whole cross-section gone too
  const peak = S.peakOf(S.peakOf(null, S.census(whole, [12]).get(12)), S.census(without(whole, (v) => v.y === 4), [12]).get(12));
  assert.equal(peak.all, 45);
  assert.deepEqual(peak.layers.get(4), [9, 1]);
  assert.equal(S.partState(S.census(without(whole, (v) => v.y === 4), [12]).get(12), peak).state, "nearly");
  assert.equal(S.partState(null, null).state, "intact");
});

test("momentum: at the start, what was left, whether it stopped", () => {
  assert.deepEqual(S.momentumOf({ momentum: 500, absorbed: 120, stoppedPm: -1 }), { momentum: 500, left: 380, stopped: false });
  assert.deepEqual(S.momentumOf({ momentum: 500, absorbed: 120, stoppedPm: 400 }), { momentum: 500, left: 0, stopped: true });
  assert.deepEqual(S.momentumOf({ momentum: 80, absorbed: 300, stoppedPm: -1 }), { momentum: 80, left: 0, stopped: false });
  assert.deepEqual(S.momentumOf(null), { momentum: null, left: null, stopped: false });
});

test("a blow's description carries every new fact, checked", () => {
  const tissue = { skin: 4, fat: 2, muscle: 9, bone: 3, nerve: 0, organ: 0, armor: 0, crushed: 0, crushedBone: 0, removed: 18 };
  const d = S.describe("blow", [0, 1, 0], 0, 0, { by: 1, weapon: "broadsword", contact: "point", momentum: 500, left: 0, stopped: true,
    tissue, part: "left-leg", partBefore: "bone", severed: "left-leg", pieceVoxels: 600, pieceShare: 0.18 });
  assert.equal(d.contact, "point");
  assert.equal(d.blunt, false);
  assert.equal(d.momentum, 500);
  assert.equal(d.left, 0);
  assert.equal(d.stopped, true);
  assert.deepEqual(d.tissue, tissue);
  assert.equal(d.part, "left-leg");
  assert.equal(d.partBefore, "bone");
  assert.equal(d.severed, "left-leg");
  assert.equal(d.pieceVoxels, 600);
  assert.equal(d.pieceShare, 0.18);
  const odd = S.describe("blow", [0, 1, 0], 0, 0, { contact: "sideways", partBefore: "shredded", pieceVoxels: 12, pieceShare: 7 });
  assert.equal(odd.contact, null);
  assert.equal(odd.partBefore, null);
  assert.equal(odd.severed, "piece", "pieces with no part named");
  assert.equal(odd.pieceShare, 1);
  assert.equal(S.describe("blow", [0, 1, 0], 0, 0, { contact: "blunt" }).blunt, true);
  const none = S.describe("blow", [0, 1, 0], 0, 0);
  assert.equal(none.stopped, false);
  assert.equal(none.pieceVoxels, 0);
  assert.equal(none.severed, null);
});

test("the voice kind: body, speaker, gesture, intensity, breathy", () => {
  const d = S.describe("voice", [0, 1.6, 0], 2, 5, { body: 2, speaker: "clone", gesture: "hit", intensity: 1.4, breathy: 0.3 });
  assert.deepEqual(d, { kind: "voice", pos: [0, 1.6, 0], by: 2, t: 5, body: 2, speaker: "clone", creature: null, sex: null, gesture: "hit", intensity: 1, hurt: 0, weak: 0, breathy: 0.3, light: false, style: null, cause: null, shape: null, inhale: false });
  const bare = S.describe("voice", [0, 1.6, 0], 1, 0, { gesture: "sing", speaker: "bard" });
  assert.equal(bare.gesture, null);
  assert.equal(bare.speaker, null);
  assert.equal(bare.body, null);
  assert.equal(bare.intensity, 0.5);
  assert.equal(bare.breathy, 0);
});

test("the cry: nothing for a blow that took nothing; more for more; a severing cries most", () => {
  const blow = (tissue, extra = {}) => S.describe("blow", [0, 1, 0], 0, 0, { tissue, ...extra });
  assert.equal(S.cryOf(blow({ skin: 0, removed: 0, crushed: 0 })), null);
  assert.equal(S.cryOf(blow(null)), null, "not known: no cry");
  const small = S.cryOf(blow({ skin: 3, removed: 3 })), big = S.cryOf(blow({ skin: 10, muscle: 80, bone: 12, removed: 102 }));
  assert.equal(small.gesture, "hit");
  assert.ok(small.intensity > 0 && small.intensity < big.intensity, `${small.intensity} < ${big.intensity}`);
  assert.ok(big.intensity <= 1);
  assert.equal(S.cryOf(blow({ crushed: 10, crushedBone: 4, removed: 0 })).gesture, "hit", "a crush hurts");
  const off = S.cryOf(blow({ skin: 2, removed: 2 }, { pieceVoxels: 40, pieceShare: 0.02 }));
  assert.equal(off.gesture, "severed");
  assert.ok(off.intensity >= 0.6);
  assert.equal(S.cryOf(blow(null, { severed: "left-hand" })).gesture, "severed");
  assert.equal(S.cryOf(null), null);
});

test("the effort: stronger heavy and charged, breathier winded", () => {
  const light = S.effortOf({ heavy: false, charge: 0 }, 1000, 1000, 1), heavy = S.effortOf({ heavy: true, charge: 1 }, 1000, 1000, 1);
  assert.equal(light.gesture, "effort");
  assert.ok(heavy.intensity > light.intensity);
  assert.ok(heavy.intensity <= 1);
  const winded = S.effortOf({ heavy: false }, 200, 1000, 0.3), gasping = S.effortOf({}, 0, 1000, 0);
  assert.ok(winded.breathy > light.breathy);
  assert.ok(gasping.breathy >= winded.breathy && gasping.breathy <= 1);
  assert.ok(S.effortOf(null, NaN, 0, NaN).breathy >= 0);
});

test("voices are rate-limited per body: one cry and one effort per gap; a severing breaks through", () => {
  const last = new Map(), gap = S.VOICE_GAP_MS;
  assert.equal(S.voiceDue(last, 1, "hit", 0), true);
  assert.equal(S.voiceDue(last, 1, "hit", gap - 1), false, "a flurry does not stack cries");
  assert.equal(S.voiceDue(last, 2, "hit", 10), true, "the other body's own");
  assert.equal(S.voiceDue(last, 1, "effort", 20), true, "an effort is another channel");
  assert.equal(S.voiceDue(last, 1, "effort", 30), false);
  assert.equal(S.voiceDue(last, 1, "severed", 40), true, "a severing's cry breaks through a hit's");
  assert.equal(S.voiceDue(last, 1, "severed", 50), false);
  assert.equal(S.voiceDue(last, 1, "hit", 40 + gap), true);
});
