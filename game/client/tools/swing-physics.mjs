// The force model's slice-2 figures (a report, no behaviour): what each
// clicked attack would be if the arm pushed the weapon along the keyed
// swing's own path with limited strength, as the live weapon (live.js) is
// pushed: its timing and the speed it reaches following from the weapon's
// inertia, and its force from mass × the speed really reached. Pure
// computation, node only; the page never loads it. Nothing in the game
// reads it.
//
//   node game/client/tools/swing-physics.mjs            -> the tables (markdown)
//   node game/client/tools/swing-physics.mjs derived    -> slice 2's rows as built
//   import { measure, model, WEAPONS } from "./swing-physics.mjs"
//
// The keyed path: each attack's swing (Attack.start → Attack.wield, the
// variant a standing fighter plays: Attack.variant with no movement),
// posed with Attack.apply at SAMPLES instants over its wind-up and active
// stage, standing, aimed level, the left hand put on a two-handed grip
// (Attack.offHand), and the weapon placed with Attack.blade (body frame:
// swing-metrics TWO_BODY). From it:
// - the impact: the instant of the active stage where the weapon passes
//   nearest the aimed spot (swing-metrics TARGET, 1.0 m ahead, 1.3 m up);
//   a thrust's, its full reach (the hand furthest along the weapon);
// - the swing's arc: walking back from the impact, the angle the weapon's
//   axis turns while it turns the way it turns at the impact; where it
//   turns the other way is the cocked point, where the forward swing starts
//   from rest (a light swing's end of wind-up; a heavy's `via`, drawn
//   further back);
// - the wind-up's arc: the angle the axis turns from the carried pose to
//   the cocked point;
// - a thrust (the head's travel from the cocked point to the impact mostly
//   along the weapon: THRUST_SHARE) is measured by the hand's travel along
//   the weapon instead of an angle.
//
// The model (the live weapon's own figures, Live.inertia, about the hand;
// its push, Live.push: ARM_PUSH_NM × 2 with two hands × strength):
// - a cut: the arm's push τ turns the weapon about the hand from rest over
//   the swing's arc θ; with gravity's work W on the balance point along the
//   keyed path, ½ I ω² = τ θ + W. Time to the impact: ∫ dθ / ω. Speed at r
//   from the hand: ω r. Momentum there (slice 1's rule across the weapon):
//   min(M, I / r²) × ω r × UNITS_PER_NS. The hand's own travel is not added
//   (the same arm's strength; counting it would count the push twice).
// - a thrust: the arm drives the weapon and BODY_SHARE_KG of the body along
//   it with force F = τ / LEVER_M over the hand's travel d: v = √(2 F d / m),
//   m = M + BODY_SHARE_KG; time √(2 d m / F); momentum m v × UNITS_PER_NS
//   (slice 1's rule along the weapon).
// - the wind-up: from the carried pose at rest to the cocked point at rest,
//   the whole push both ways: 2 √(θ_w I / τ) (a thrust's: 2 √(d_w m / F));
//   gravity is left out of it.
// - a full charge: a fuller wind-up, CHARGE_ARC more arc (a thrust's,
//   CHARGE_TRAVEL more travel) before the same swing, level (no more
//   gravity's work).
// - click to impact: the wind-up and the time to the impact (today's: the
//   authored wind-up and the impact's share of the authored active stage).
// LEVER_M, CHARGE_ARC and CHARGE_TRAVEL are this report's assumptions, not
// game constants.
import { rig } from "./record-strike-lines.mjs";
import { ARMS } from "./record-clash-lines.mjs";
import { TARGET, segmentGap, TWO_BODY } from "./swing-metrics.mjs";
import { load } from "../test/load.mjs";
import { derivedArms } from "./force-rows.mjs";

load(["weapons.js", "live.js"]);
const { Attack, Motion, Rig, Live } = globalThis;

export const SAMPLES = 600;
export const LEVER_M = 0.3;
export const CHARGE_ARC = Math.PI / 4;
export const CHARGE_TRAVEL = 0.15;
export const THRUST_SHARE = 0.7;
const G = 9.81;

// The second row's rows and attacks, as game/src/arms.rs seeds them
// (2026-11-18; the first row's come from record-clash-lines' ARMS, which
// the pinned recorders use).
const z = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({ from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, pierce_pm: 1000, ...flags });
const part = (name, from_mm, to_mm, width_mm, thickness_mm, material) => ({ name, from_mm, to_mm, width_mm, thickness_mm, material });
const row = (grip_mm, length_mm, hands, speed_pm, zones, parts) => ({ grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area, blade_mm: length_mm, length_mm, hands, speed_pm, zones, parts });
const attack = (base_momentum, windup_ms, active_ms, recover_ms) => ({ base_momentum, windup_ms, active_ms, recover_ms });
const SECOND = {
  weapons: {
    scimitar: row(115, 800, 1, 1000, [z(0, 800, "edged", 1, 45)], [part("pommel", -140, -115, 24, 24, "steel"), part("grip", -115, -8, 28, 22, "wood"), part("guard", -8, 0, 110, 8, "steel"), part("blade", 0, 800, 34, 3, "steel")]),
    falchion: row(115, 720, 1, 1000, [z(0, 720, "edged", 1, 50)], [part("pommel", -140, -115, 26, 26, "steel"), part("grip", -115, -8, 28, 22, "wood"), part("guard", -8, 0, 130, 8, "steel"), part("blade", 0, 450, 34, 3, "steel"), part("belly", 450, 720, 46, 3, "steel")]),
    machete: row(120, 460, 1, 1000, [z(0, 460, "edged", 1, 50)], [part("grip", -130, 0, 30, 22, "wood"), part("blade", 0, 460, 45, 3, "steel")]),
    katana: row(120, 700, 1, 1000, [z(0, 700, "edged", 1, 40, { pointed: true })], [part("grip", -270, -8, 32, 25, "wood"), part("guard", -8, 0, 75, 8, "steel"), part("blade", 0, 700, 33, 4, "steel")]),
    rapier: row(110, 1050, 1, 1000, [z(0, 1050, "edged", 1, 20, { pointed: true, pierce_pm: 450 })], [part("pommel", -140, -110, 30, 30, "steel"), part("grip", -110, -12, 26, 22, "wood"), part("guard", -12, 0, 110, 10, "steel"), part("blade", 0, 1050, 18, 4, "steel")]),
    zweihander: row(300, 1300, 2, 1000, [z(0, 1300, "edged", 2, 45, { pointed: true })], [part("pommel", -440, -400, 38, 38, "steel"), part("grip", -400, -15, 34, 30, "wood"), part("guard", -15, 0, 300, 12, "steel"), part("blade", 0, 1300, 42, 4, "steel")]),
    "executioners-sword": row(250, 900, 2, 1000, [z(0, 900, "edged", 2, 60)], [part("pommel", -340, -300, 34, 34, "steel"), part("grip", -300, -12, 32, 28, "wood"), part("guard", -12, 0, 220, 12, "steel"), part("blade", 0, 900, 60, 3, "steel")]),
    sledgehammer: row(150, 880, 2, 250, [z(0, 820, "blunt", 15, 1900), z(820, 880, "blunt", 65, 1700)], [part("haft", -150, 820, 30, 28, "wood"), part("head", 820, 880, 130, 50, "iron")]),
    axe: row(120, 600, 1, 250, [z(0, 520, "blunt", 12, 1900), z(520, 600, "edged", 3, 60)], [part("haft", -120, 520, 30, 25, "wood"), part("head", 520, 600, 100, 9, "steel")]),
  },
  attacks: {
    "scimitar/light": attack(88, 160, 150, 230), "scimitar/heavy": attack(480, 380, 190, 440),
    "falchion/light": attack(95, 170, 155, 245), "falchion/heavy": attack(520, 400, 195, 460),
    "machete/light": attack(80, 140, 130, 200), "machete/heavy": attack(400, 330, 170, 380),
    "katana/light": attack(90, 165, 150, 240), "katana/heavy": attack(500, 400, 190, 460),
    "katana/light-2h": attack(120, 138, 125, 400), "katana/heavy-2h": attack(667, 333, 158, 767),
    "rapier/light": attack(70, 150, 150, 230), "rapier/heavy": attack(280, 360, 190, 420),
    "zweihander/light": attack(200, 240, 165, 580), "zweihander/heavy": attack(1100, 500, 210, 1050),
    "executioners-sword/light": attack(170, 230, 165, 540), "executioners-sword/heavy": attack(950, 480, 200, 1000),
    "sledgehammer/light": attack(220, 300, 180, 650), "sledgehammer/heavy": attack(1300, 600, 230, 1200),
    "axe/light": attack(110, 220, 170, 300), "axe/heavy": attack(600, 460, 210, 540),
  },
};
const ROWS = { ...ARMS.weapons, ...SECOND.weapons };
const DEFS = { ...ARMS.attacks, ...SECOND.attacks };
const MATERIALS = ARMS.materials;
// Both rows' arms, authored, in the arms JSON's shape (force-rows.mjs's
// `derivedArms` makes the server's slice-2 rows of it).
export const ALL_ARMS = { weapons: ROWS, attacks: DEFS, materials: MATERIALS };
// Every weapon on the racks (the first row, then the second), and the
// items on them that are not live (their attacks are out of the model).
export const WEAPONS = ["broadsword", "dagger", "spear", "mace", "morning-star", ...Object.keys(SECOND.weapons)];
export const NOT_LIVE = ["gloves", "round-shield", "kite-shield", "buckler"];

const sub = (a, b) => a.map((v, i) => v - b[i]);
const add = (a, b) => a.map((v, i) => v + b[i]);
const scale = (a, k) => a.map((v) => v * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => scale(a, 1 / norm(a));
const angle = (a, b) => Math.atan2(norm(cross(a, b)), dot(a, b));

const STANDING = Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
const copy = () => { const a = {}; for (const k in STANDING) a[k] = STANDING[k] instanceof Float64Array || Array.isArray(STANDING[k]) ? Float64Array.from(STANDING[k]) : STANDING[k]; return a; };

// The attacks a weapon has: [{ key, kind, grip, shape (the row the grip
// holds: spear-1h's own) }].
export function attacksOf(id) {
  const w = ROWS[id], out = [];
  for (const kind of ["light", "heavy"]) {
    if (DEFS[`${id}/${kind}`]) out.push({ key: kind, kind, grip: Number(w.hands) === 2 ? 2 : 1, shape: w });
    for (const g of [1, 2]) {
      const k = `${kind}-${g}h`;
      if (DEFS[`${id}/${k}`]) out.push({ key: k, kind, grip: g, shape: ROWS[`${id}-${g}h`] || w });
    }
  }
  return out;
}

// The keyed path measured (see the header): { variant, style, n, ms (per
// sample), impact, cocked (sample indices), arc, windupArc (radians), thrust
// (bool), travel, windupTravel (m, a thrust's hand along the weapon),
// drop (m, the balance point's fall from the cocked point to the impact;
// − a rise), animHead (m/s, the keyed animation's own head speed at the
// impact: today's), todayImpactMs (click to impact, today) }.
export function measure(id, a) {
  const def = DEFS[`${id}/${a.key}`], w = a.shape;
  const st = Attack.style(w, a.grip);
  const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false, crouch: false }, st, a.kind);
  const swing = Attack.wield(Attack.start(def, a.kind, variant, 0, { pitch: 0 }), w, { grip: a.grip });
  const fig = Live.inertia(w, MATERIALS), hand = Live.handMm(w) / 1000, head = Live.headMm(w) / 1000;
  const total = swing.windup + swing.active, n = SAMPLES, ms = total / (n - 1);
  const S = [];
  for (let i = 0; i < n; i++) {
    const t = i * ms, ang = Attack.apply(rig, copy(), swing, t, w, "right", a.grip);
    if (swing.style === "blade2") Attack.offHand(rig, ang, w);
    const bones = Rig.matrices(rig, TWO_BODY, Rig.clamp(rig, ang));
    const b = Attack.blade(rig, bones, w, "right"), u = unit(sub(b.tip, b.base));
    const h = add(b.base, scale(u, hand));
    S.push({ t, base: b.base, tip: b.tip, u, hand: h, headAt: add(b.base, scale(u, head)), bal: add(h, scale(u, fig.balance)), gap: segmentGap(TARGET, b.base, b.tip) });
  }
  const first = S.findIndex((s) => s.t >= swing.windup);
  let impact = first;
  for (let i = first; i < n; i++) if (S[i].gap < S[impact].gap) impact = i;
  // a thrust: the head's travel into the impact mostly along the weapon.
  // Its impact is the stroke's full reach (the hand furthest along the
  // weapon in the active stage: a long shaft lies across the aimed spot
  // from the start, so the spot does not say when the point arrives; a
  // push from rest is fastest where it ends)
  const into = sub(S[impact].headAt, S[Math.max(0, impact - 6)].headAt);
  const thrust = norm(into) > 0 && Math.abs(dot(unit(into), S[impact].u)) > THRUST_SHARE;
  if (thrust) {
    const u = S[n - 1].u;
    for (let i = first; i < n; i++) if (dot(S[i].hand, u) > dot(S[impact].hand, u)) impact = i;
  }
  // walk back to the cocked point
  let cocked = impact, arc = 0, travel = 0;
  if (thrust) {
    // (the hand's travel along the weapon; a sample's jitter under 0.5 mm
    // does not end it)
    const dir = S[impact].u;
    for (let i = impact; i > 0; i--) {
      const d = dot(sub(S[i].hand, S[i - 1].hand), dir);
      if (d < -5e-4) break;
      travel += Math.max(0, d); cocked = i - 1;
    }
  } else {
    let ref = [0, 0, 0];
    for (let i = impact; i > Math.max(0, impact - 4); i--) ref = add(ref, cross(S[i - 1].u, S[i].u));
    for (let i = impact; i > 0; i--) {
      const w1 = cross(S[i - 1].u, S[i].u);
      if (norm(w1) > 1e-5 && dot(w1, ref) < 0) break;
      arc += angle(S[i - 1].u, S[i].u); cocked = i - 1;
    }
  }
  let windupArc = 0, windupTravel = 0;
  for (let i = 1; i <= cocked; i++) { windupArc += angle(S[i - 1].u, S[i].u); windupTravel += norm(sub(S[i].hand, S[i - 1].hand)); }
  const dt = ms / 1000, i0 = Math.max(1, impact), i1 = Math.min(n - 1, impact + 1);
  return {
    variant, style: swing.style, n, ms, impact, cocked, thrust, arc, windupArc, travel, windupTravel,
    drop: S[cocked].bal[1] - S[impact].bal[1],
    animHead: norm(sub(S[i1].headAt, S[i0 - 1].headAt)) / ((i1 - i0 + 1) * dt),
    todayImpactMs: S[impact].t, def, fig, samples: S,
  };
}

// The model for a measured attack (see the header) at `strength` (0..1),
// `charged` (a full charge: the fuller wind-up). { tau, impactMs (from
// the cocked point), windupMs, clickMs, omega (rad/s), tip, mid, head (m/s
// at the tip, the blade's middle, the head: the struck point), momentum
// { tip, mid, head } (units), stalls (the arm cannot bring it there) }.
export function model(m, grip, strength = 1, charged = false) {
  const f = m.fig, tau = Live.push(grip, strength), U = Live.UNITS_PER_NS;
  if (m.thrust) {
    const F = tau / LEVER_M, mass = f.mass + Live.BODY_SHARE_KG, d = m.travel + (charged ? CHARGE_TRAVEL : 0);
    const v = Math.sqrt((2 * F * d) / mass), impact = Math.sqrt((2 * d * mass) / F), windup = 2 * Math.sqrt((m.windupTravel * mass) / F);
    const p = mass * v * U;
    return { tau, impactMs: impact * 1000, windupMs: windup * 1000, clickMs: (windup + impact) * 1000, omega: 0, tip: v, mid: v, head: v, momentum: { tip: p, mid: p, head: p }, stalls: false };
  }
  // along the path from the cocked point: the energy at each step
  const S = m.samples, extra = charged ? CHARGE_ARC : 0;
  let theta = extra, E = tau * extra, t = extra > 0 ? Math.sqrt((2 * extra * f.turn) / tau) : 0, stalls = false;
  for (let i = m.cocked + 1; i <= m.impact; i++) {
    const dth = angle(S[i - 1].u, S[i].u), dW = -f.mass * G * (S[i].bal[1] - S[i - 1].bal[1]);
    const before = Math.sqrt(Math.max(0, (2 * E) / f.turn));
    E += tau * dth + dW; theta += dth;
    if (E <= 0) { stalls = true; E = 0; }
    const after = Math.sqrt(Math.max(0, (2 * E) / f.turn)), mean = (before + after) / 2;
    if (dth > 0) t += mean > 1e-6 ? dth / mean : Math.sqrt((2 * dth * f.turn) / tau);
  }
  const omega = Math.sqrt(Math.max(0, (2 * E) / f.turn));
  const windup = 2 * Math.sqrt((m.windupArc * f.turn) / tau);
  const rTip = f.reach, rMid = (f.reach - f.hand / 1000) / 2, rHead = f.head; // (the middle of its length: the base is −hand mm from the hand)
  const at = (r) => omega * r, p = (r) => Math.min(f.mass, f.turn / (r * r)) * omega * r * U;
  return {
    tau, impactMs: t * 1000, windupMs: windup * 1000, clickMs: (windup + t) * 1000, omega,
    tip: at(rTip), mid: at(rMid), head: at(rHead), momentum: { tip: p(rTip), mid: p(rMid), head: p(rHead) }, stalls,
  };
}

// A swing of `arc` radians in the upright plane, centred on level, down
// (from +arc/2 to −arc/2) or up, from rest, for the figures `f` at push
// `tau`: { ms, head (m/s), momentum (units at the head) }, or stalls.
export function upright(f, tau, arc, down) {
  const steps = 2000, d = arc / steps;
  let E = 0, t = 0, el = down ? arc / 2 : -arc / 2;
  for (let i = 0; i < steps; i++) {
    const next = el + (down ? -d : d), dW = -f.mass * G * f.balance * (Math.sin(next) - Math.sin(el));
    const before = Math.sqrt(Math.max(0, (2 * E) / f.turn));
    E += tau * d + dW;
    if (E <= 0) return { stalls: true };
    const after = Math.sqrt((2 * E) / f.turn);
    t += d / ((before + after) / 2 || Math.sqrt((2 * d * f.turn) / tau));
    el = next;
  }
  const omega = Math.sqrt((2 * E) / f.turn), r = f.head;
  return { ms: t * 1000, head: omega * r, momentum: Math.min(f.mass, f.turn / (r * r)) * omega * r * Live.UNITS_PER_NS };
}

const deg = (r) => Math.round((r * 180) / Math.PI);
const f0 = (x) => (Number.isFinite(x) ? Math.round(x).toString() : "-");
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "-");
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : "-");

// Every row measured and modelled: [{ id, a, m, full, charged, half, halfCharged }].
export function all() {
  const out = [];
  for (const id of WEAPONS) for (const a of attacksOf(id)) {
    const m = measure(id, a);
    out.push({ id, a, m, full: model(m, a.grip, 1), charged: model(m, a.grip, 1, true), half: model(m, a.grip, 0.5), halfCharged: model(m, a.grip, 0.5, true) });
  }
  return out;
}

export function tables(rows = all()) {
  const L = [];
  const fig = (r) => r.m.fig;
  L.push("### Figures and the keyed paths", "");
  L.push("| weapon | attack | hands | variant | mass kg | balance m | I kg·m² | head m | kind | wind-up arc | swing arc / travel | animation's head m/s |");
  L.push("|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const r of rows) {
    const f = fig(r), m = r.m;
    L.push(`| ${r.id} | ${r.a.key} | ${r.a.grip} | ${m.variant} | ${f2(f.mass)} | ${f2(f.balance)} | ${f.turn.toFixed(3)} | ${f2(f.head)} | ${m.thrust ? "thrust" : "cut"} | ${m.thrust ? `${f2(m.windupTravel)} m` : `${deg(m.windupArc)}°`} | ${m.thrust ? `${f2(m.travel)} m` : `${deg(m.arc)}°`} | ${f1(m.animHead)} |`);
  }
  const block = (title, key, keyC) => {
    L.push("", `### ${title}`, "");
    L.push("| weapon | attack | today wind-up / active / recover ms | today click→impact ms | today momentum | model wind-up ms | model swing→impact ms | model click→impact ms (× today) | tip m/s | mid m/s | momentum at the head (at mid) | × today | charged: click→impact ms | charged: head m/s | charged: momentum at the head | × today charged (today ×2.5) |");
    L.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
    for (const r of rows) {
      const d = r.m.def, x = r[key], c = r[keyC];
      const stall = x.stalls ? " (stalls)" : "";
      L.push(`| ${r.id} | ${r.a.key} | ${d.windup_ms} / ${d.active_ms} / ${d.recover_ms} | ${f0(r.m.todayImpactMs)} | ${d.base_momentum} | ${f0(x.windupMs)} | ${f0(x.impactMs)}${stall} | ${f0(x.clickMs)} (${f2(x.clickMs / r.m.todayImpactMs)}) | ${f1(x.tip)} | ${f1(x.mid)} | ${f0(x.momentum.head)} (${f0(x.momentum.mid)}) | ${f2(x.momentum.head / d.base_momentum)} | ${f0(c.clickMs)} | ${f1(c.head)} | ${f0(c.momentum.head)} | ${f2(c.momentum.head / (d.base_momentum * 2.5))} |`);
    }
  };
  block("Full strength (a fresh fighter)", "full", "charged");
  block("Half strength (a tired fighter)", "half", "halfCharged");
  // gravity: the heaviest and lightest weapons, down versus up
  L.push("", "### Down versus up (gravity)", "");
  L.push("Each weapon's own heavy swing arc, turned into the upright plane and centred on level, from rest: brought down from above versus lifted from below.", "");
  L.push("| weapon | hands | strength | arc | down: ms / head m/s / momentum | up: ms / head m/s / momentum | up ÷ down time |");
  L.push("|---|---|---|---|---|---|---|");
  for (const [id, hands] of [["sledgehammer", 2], ["zweihander", 2], ["dagger", 1], ["machete", 1]]) {
    const f = Live.inertia(ROWS[id], MATERIALS), r = rows.find((x) => x.id === id && x.a.kind === "heavy" && x.a.grip === hands);
    const arc = r && !r.m.thrust ? r.m.arc : Math.PI / 2;
    for (const s of [1, 0.5]) {
      const tau = Live.push(hands, s), dn = upright(f, tau, arc, true), up = upright(f, tau, arc, false);
      const cell = (o) => (o.stalls ? "cannot lift it" : `${f0(o.ms)} / ${f1(o.head)} / ${f0(o.momentum)}`);
      L.push(`| ${id} | ${hands} | ${s} | ${deg(arc)}° | ${cell(dn)} | ${cell(up)} | ${up.stalls ? "∞" : f2(up.ms / dn.ms)} |`);
    }
  }
  return L.join("\n");
}

// Slice 2 as built (game/src/force.rs; its copy, force-rows.mjs): each
// clicked row authored and as the server now derives it, with click to
// impact (the wind-up and the impact's share of the active stage, as
// "today" above, the share kept).
export function derivedTable(rows = all()) {
  const D = derivedArms(ALL_ARMS).attacks, L = [];
  L.push("| weapon | attack | authored force | wind-up / active / recover ms | click→impact ms | derived force | wind-up / active / recover ms | click→impact ms |");
  L.push("|---|---|---|---|---|---|---|---|");
  for (const r of rows) {
    const a = r.m.def, d = D[`${r.id}/${r.a.key}`], share = (r.m.todayImpactMs - a.windup_ms) / a.active_ms;
    L.push(`| ${r.id} | ${r.a.key} | ${a.base_momentum} | ${a.windup_ms} / ${a.active_ms} / ${a.recover_ms} | ${f0(r.m.todayImpactMs)} | ${d.base_momentum} | ${d.windup_ms} / ${d.active_ms} / ${d.recover_ms} | ${f0(d.windup_ms + share * d.active_ms)} |`);
  }
  return L.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv[2] === "derived") console.log(derivedTable());
  else console.log(tables());
}
