// The one-item paths as they were before stage 3D (commit ced5c11), pinned
// as hashes of their joint numbers: a lone carry in each hand for each
// carried family, a lone Clone.finish (fresh, tired, guarding), the carried
// pose eased for one item (Hands.carryBlend), and the both-hands-empty
// punch. Each recorder below uses only what the code had at ced5c11 (the
// "old" calls) and, given `fresh: true`, the calls 3D-1 added for the same
// one-item case (which must give the same numbers). The literals in the
// tests were recorded by these recorders run on a scratch export of
// ced5c11; never re-record them: a difference is a regression.
import crypto from "node:crypto";

const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({ from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, ...flags });
const row = (grip_mm, length_mm, hands, zones) => ({ grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area, blade_mm: length_mm, length_mm, hands, zones });
const attack = (base_momentum, windup_ms, active_ms, recover_ms) => ({ base_momentum, windup_ms, active_ms, recover_ms });
export const PIN_ARMS = {
  weapons: {
    broadsword: row(120, 900, 1, [zone(0, 900, "edged", 2, 45)]),
    dagger: row(100, 280, 1, [zone(0, 280, "edged", 2, 25, { pointed: true })]),
    fist: row(0, 60, 1, [zone(0, 60, "blunt", 30, 30, { soft: true })]),
    mace: row(120, 700, 1, [zone(0, 520, "blunt", 12, 10), zone(520, 700, "blunt", 55, 60)]),
    spear: row(300, 2100, 2, [zone(0, 1800, "blunt", 15, 20), zone(1800, 2100, "piercing", 6, 4, { pointed: true })]),
    "spear-1h": row(1200, 1200, 1, [zone(0, 900, "blunt", 15, 20), zone(900, 1200, "piercing", 6, 4, { pointed: true })]),
  },
  attacks: {
    "broadsword/light": attack(88, 180, 160, 260), "broadsword/heavy": attack(500, 420, 200, 480),
    "dagger/light": attack(50, 120, 110, 180), "fist/light": attack(30, 100, 100, 160), "fist/heavy": attack(90, 260, 140, 300),
  },
};
const W = PIN_ARMS.weapons;
const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
const walking = { speed: 5, stride: 0.9, air: 0, boost: 0, t: 3 };

// sha1 of the joints of every angle set in `list` (all of rig's joints, in
// order, numbers as JSON writes them) and of their lifts
export function hashOf(rig, list) {
  const h = crypto.createHash("sha1");
  for (const a of list) h.update(JSON.stringify([a.lift ?? null, ...Object.keys(rig.joints).map((k) => (a[k] ? Array.from(a[k]) : null))]));
  return h.digest("hex");
}

// Each carried family, in each hand, standing and walking: [name, row, grip]
export const CARRIED = [["blade", W.broadsword, 1], ["blade mace", W.mace, 1], ["short", W.dagger, 1], ["blade2", W.broadsword, 2], ["blade2 mace", W.mace, 2], ["spear", W.spear, 2], ["spear1", W["spear-1h"], 1], ["fists", W.fist, 1]];
export function loneCarries(rig, fresh = false) {
  const { Motion, Attack } = window, out = [];
  for (const [, r, grip] of CARRIED) for (const hand of ["left", "right"]) for (const m of [standing, walking]) {
    const a = Motion.angles(rig, m);
    if (fresh === "carry") Attack.carry(rig, a, r, hand, grip, false);
    else if (fresh === "absent") Attack.carry(rig, a, r, hand, grip);
    else Attack.apply(rig, a, null, 0, r, hand, grip);
    out.push(a);
  }
  return hashOf(rig, out);
}

// A lone Clone.finish: sword in the right, dagger in the left, nothing;
// fresh, tired, guarding, tired and guarding, and given a knock
export function loneFinish(rig, fresh = false) {
  const { Motion, Rig, Clone } = window, out = [];
  const holdsOf = (k, item, weapon) => new Map(k ? [[k, { item, weapon }]] : []);
  const flinch = { at: 900, side: 1, push: 0.6 }, aim = { level: 0.5, side: -0.3 };
  for (const [holds, r] of [[holdsOf("2:1", 2, "broadsword"), W.broadsword], [holdsOf("2:0", 6, "dagger"), W.dagger], [holdsOf(null), null]]) {
    for (const extra of [{}, { breath: { sag: 1, gasp: 0.5 } }, { guard: { aim, weight: 1 } }, { guard: { aim, weight: 0.4 }, breath: { sag: 0.7, gasp: 0 } }, { give: { dir: [1, 0, 0], amount: 1, metres: 0.3 } }]) {
      const s = { pos: [0, 0, 4], yaw: 0, pitch: 0, roll: 0, lift: 0, ...standing, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1], ...extra };
      const a = Motion.angles(rig, s, Rig.zero(rig));
      if (fresh) Clone.finish(rig, s, a, holds, flinch, 1000, r, false, 1, null, 2, PIN_ARMS);
      else Clone.finish(rig, s, a, holds, flinch, 1000, r, false, 1);
      out.push(a);
    }
  }
  return hashOf(rig, out);
}

// Hands.carryBlend for one item: a grip change, a change mid-blend, a
// hand change, a swing, a swap, nothing, taken up again
export function loneBlend(rig, fresh = false) {
  const { Hands } = window, out = [], st = {}, B = Hands.CARRY_BLEND_MS;
  const pose = (v) => Object.fromEntries(Object.keys(rig.joints).map((k) => [k, Float64Array.from(rig.joints[k].dofs, (_, i) => v + i)]));
  const steps = [
    [{ item: 1, hand: "right", grip: 1 }, false, 0, 0], [{ item: 1, hand: "right", grip: 2 }, false, 10, 1000], [{ item: 1, hand: "right", grip: 2 }, false, 10, 1000 + B / 3],
    [{ item: 1, hand: "right", grip: 1 }, false, 0, 1000 + B / 2], [{ item: 1, hand: "right", grip: 1 }, false, 0, 1100 + B], [{ item: 1, hand: "left", grip: 1 }, false, 4, 3000],
    [{ item: 1, hand: "left", grip: 1 }, false, 4, 3000 + B / 4], [{ item: 1, hand: "right", grip: 2 }, true, 7, 4000], [{ item: 2, hand: "right", grip: 2 }, false, 9, 5000],
    [null, false, 1, 6000], [{ item: 2, hand: "right", grip: 1 }, false, 3, 7000], [{ item: 2, hand: "right", grip: 2 }, false, 5, 7100],
  ];
  for (const [c, swinging, v, now] of steps) out.push(Hands.carryBlend(st, fresh && c ? [c] : c, swinging, pose(v), now));
  return hashOf(rig, out);
}

// The both-hands-empty punch: each kind and fist variant, begun as a click
// begins it (Overhead.beginSwing), posed through its whole swing; `hand`
// ("left" | "right"): asked by that hand's button (3D-1), else by kind
export function emptyPunch(rig, hand = undefined) {
  const { Motion, Attack, Weapons, Overhead } = window, out = [];
  for (const kind of ["light", "heavy"]) for (const v of ["jab", "cross", "straight", "lunging-straight", "hook-left", "hook-right", "hammer"]) {
    const h = Weapons.swingFor(PIN_ARMS, new Map(), 1, kind, hand);
    const s = Overhead.beginSwing(h, kind, v, 1000, null, { over: false, pitch: 0, feet: 0 }, rig, { left: true, right: true });
    for (let t = 990; t < 1000 + s.windup + s.active + s.recover + 20; t += 9) out.push(Attack.apply(rig, Motion.angles(rig, standing), s, t, h.row, h.hand, 1));
  }
  return hashOf(rig, out);
}
