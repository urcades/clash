// The force model's slice 2, the tools' copy: every clicked attack row as
// the server derives it (game/src/force.rs, `force::effective`), for the
// offline tools that run on a copy of the arms (duel-sim.mjs) and for the
// check that swing-physics.mjs agrees with the server. The game's browser
// does not use it: it reads the derived rows from the server's arms JSON.
// The same integer arithmetic as the server (BigInt), so the rows are the
// server's to the unit and the millisecond.
//
//   import { derivedArms, effective, family, matter } from "./force-rows.mjs"
//
// The rule (the owner's): the broadsword's rows are the blades' reference,
// the mace's the hafted heads' (more than one zone, a blunt haft first),
// the two-handed spear's the one-handed spear's; every other weapon's
// light/heavy row (and its other grip's) is the reference's row of that
// kind and grip scaled by the weapon's matter:
// - swung or hafted: force × min(M r², I) / (r √I), timing × √I (each
//   against the reference's own);
// - thrust: force × √(τ m), timing × √(m / τ), m = M + THRUST_BODY_SHARE_G,
//   τ 2 with two hands, 1 with one.
// Fists, gloves, shields (a soft zone, a plate), the dagger and the
// morning star (KEEPS_ITS_ROWS, the owner's rulings) are their stored rows.

export const SWUNG_REFERENCE = "broadsword";
export const HAFTED_REFERENCE = "mace";
export const KEEPS_ITS_ROWS = ["morning-star"];
export const THRUST_REFERENCE = "spear";
export const THRUST_REFERENCE_GRIP = 2;
export const THRUST_BODY_SHARE_G = 146n;
export const SHORT_MM = 400;

const isqrt = (n) => {
  if (n < 0n) throw new Error("isqrt of a negative");
  if (n < 2n) return n;
  let x = BigInt(Math.floor(Math.sqrt(Number(n))));
  while (x * x > n) x -= 1n;
  while ((x + 1n) * (x + 1n) <= n) x += 1n;
  return x;
};
const divRound = (n, d) => (n + d / 2n) / d;
const max1 = (x) => (x < 1n ? 1n : x);

// "swung" | "hafted" | "thrust" | null (not derived: a plate, a soft zone,
// no parts, a dagger).
export function family(w) {
  if (!w || w.plate || (w.zones || []).some((z) => z.soft) || !(w.parts || []).length) return null;
  const last = w.zones[w.zones.length - 1];
  if (!last) return null;
  if (last.pointed && last.contact === "piercing") return "thrust";
  if (w.zones.length === 1 && last.pointed && last.contact === "edged" && w.length_mm > 0 && w.length_mm < SHORT_MM) return null;
  if (w.zones.length > 1 && w.zones[0].contact === "blunt") return "hafted";
  return "swung";
}

// live.rs hand_mm / head_mm.
const handMm = (w) => { const l = w.zones[w.zones.length - 1]; return l && l.pointed && l.contact === "piercing" ? 0 : -w.grip_mm; };
const headMm = (w) => { const l = w.zones[w.zones.length - 1]; return l ? Math.trunc((l.from_mm + l.to_mm) / 2) : Math.trunc(w.length_mm / 2); };
const partG = (p, density) => BigInt(Math.floor(((p.to_mm - p.from_mm) * p.width_mm * p.thickness_mm * density) / 1_000_000));

// { mass_g, turn (g·mm²), head_mm } as BigInt, or null.
export function matter(w, materials) {
  const h = BigInt(handMm(w));
  let mass = 0n, turn3 = 0n;
  for (const p of w.parts) {
    const m = materials[p.material];
    if (!m) continue;
    const g = partG(p, m.density);
    if (g <= 0n) continue;
    const r1 = BigInt(p.from_mm) - h, r2 = BigInt(p.to_mm) - h;
    mass += g; turn3 += g * (r1 * r1 + r1 * r2 + r2 * r2);
  }
  const turn = turn3 / 3n, head = BigInt(headMm(w)) - h;
  return mass > 0n && turn > 0n && head > 0n ? { mass_g: mass, turn, head_mm: head } : null;
}

const rootTurn = (m) => max1(isqrt(m.turn * 1_000_000n));
const shownX = (m) => { const a = m.mass_g * m.head_mm * m.head_mm; return a < m.turn ? a : m.turn; };
const push = (grip) => (grip >= 2 ? 2n : 1n);
const scaled = (t, num, den) => Number(divRound(BigInt(Math.max(0, t)) * num, max1(den)));

export function derive(fam, w, grip, ref, rm, refGrip) {
  let fn, fd, tn, td;
  if (fam === "swung" || fam === "hafted") {
    const sw = rootTurn(w), sr = rootTurn(rm);
    fn = shownX(w) * rm.head_mm * sr; fd = shownX(rm) * w.head_mm * sw; tn = sw; td = sr;
  } else {
    const S = 1_000_000_000_000n, mw = w.mass_g + THRUST_BODY_SHARE_G, mr = rm.mass_g + THRUST_BODY_SHARE_G;
    const pw = push(grip), pr = push(refGrip);
    fn = isqrt(pw * mw * S); fd = max1(isqrt(pr * mr * S)); tn = isqrt(mw * pr * S); td = max1(isqrt(mr * pw * S));
  }
  return {
    base_momentum: scaled(ref.base_momentum, fn, fd),
    windup_ms: scaled(ref.windup_ms, tn, td),
    active_ms: scaled(ref.active_ms, tn, td),
    recover_ms: scaled(ref.recover_ms, tn, td),
  };
}

const baseKind = (a) => a.replace(/-[12]h$/, "");
const gripAttack = (kind, grip, def) => (grip === def ? kind : `${kind}-${grip}h`);
const gripOf = (a, def) => (a.endsWith("-2h") ? 2 : a.endsWith("-1h") ? 1 : def);

// (slice 4) force::wind_ratio: the arm's push held for the derived time
// against the reference's, per mille (a cut's √I ÷ √I_ref; a thrust's
// push × √(m / push)).
export function windRatio(fam, w, grip, rm, refGrip) {
  let num, den;
  if (fam === "swung" || fam === "hafted") {
    num = rootTurn(w); den = rootTurn(rm);
  } else {
    const S = 1_000_000_000_000n, mw = w.mass_g + THRUST_BODY_SHARE_G, mr = rm.mass_g + THRUST_BODY_SHARE_G;
    const pw = push(grip), pr = push(refGrip);
    num = pw * isqrt(mw * pr * S); den = pr * max1(isqrt(mr * pw * S));
  }
  return Number(divRound(1000n * num, max1(den)));
}

// The row `weapon`/`attack` as the server serves it (`arms` in the shape of
// the server's arms JSON or record-clash-lines' ARMS), or null.
export function effective(arms, weapon, attack) {
  const d = derivation(arms, weapon, attack);
  return d && (d.stored || derive(d.fam, d.w, d.grip, d.refStored, d.rm, d.refGrip));
}
// (slice 4) force::wind_pm: 1000 for a row as stored (or none).
export function windPm(arms, weapon, attack) {
  const d = derivation(arms, weapon, attack);
  return d && !d.stored ? windRatio(d.fam, d.w, d.grip, d.rm, d.refGrip) : 1000;
}
// { stored } (read as stored), { fam, w, grip, refStored, rm, refGrip }, or null.
function derivation(arms, weapon, attack) {
  const stored0 = arms.attacks[`${weapon}/${attack}`];
  if (!stored0) return null;
  const stored = { stored: stored0 };
  const kind = baseKind(attack);
  const row = arms.weapons[weapon], fam = family(row);
  if ((kind !== "light" && kind !== "heavy") || !fam || KEEPS_ITS_ROWS.includes(weapon)) return stored;
  const def = row.hands >= 2 ? 2 : 1, grip = gripOf(attack, def);
  const [ref, refGrip] = fam === "swung" ? [SWUNG_REFERENCE, grip] : fam === "hafted" ? [HAFTED_REFERENCE, grip] : [THRUST_REFERENCE, THRUST_REFERENCE_GRIP];
  if (weapon === ref && grip === refGrip) return stored;
  const refRow = arms.weapons[ref];
  if (!refRow) return stored;
  const refDef = refRow.hands >= 2 ? 2 : 1;
  const refStored = arms.attacks[`${ref}/${gripAttack(kind, refGrip, refDef)}`];
  if (!refStored) return stored;
  const shape = (name, w, g, d) => arms.weapons[gripAttack(name, g, d)] || w;
  const w = matter(shape(weapon, row, grip, def), arms.materials), rm = matter(shape(ref, refRow, refGrip, refDef), arms.materials);
  if (!w || !rm) return stored;
  return { fam, w, grip, refStored, rm, refGrip };
}

// A copy of `arms` with every attack row the server's derived one (and,
// stats and builds 1c, each great weapon's `one_hand`, as the server's
// arms frame carries it: oneHand).
export function derivedArms(arms) {
  const attacks = {};
  for (const key of Object.keys(arms.attacks)) {
    const [weapon, attack] = key.split("/");
    attacks[key] = { ...effective(arms, weapon, attack), wind_pm: windPm(arms, weapon, attack) };
  }
  const weapons = { ...arms.weapons };
  for (const id of Object.keys(weapons)) {
    const one = oneHand(arms, id);
    if (one) weapons[id] = { ...weapons[id], one_hand: one };
  }
  return { ...arms, weapons, attacks };
}

// Stats and builds, 1c (force::one_handable, build::one_hand_push_pm and
// the derived `-1h` rows): a great weapon's one-handed unlock, or null:
// two-handed by default, swung or hafted, not kept to its rows, with no
// stored light-1h row; push_pm = ⌈1000 × I ÷ I_broadsword⌉; its light-1h
// and heavy-1h the one-handed reference's rows scaled by its matter.
export function oneHand(arms, id) {
  const row = arms.weapons[id], fam = row && family(row);
  if (!row || !(row.hands >= 2) || KEEPS_ITS_ROWS.includes(id) || (fam !== "swung" && fam !== "hafted")) return null;
  if (arms.attacks[`${id}/light-1h`]) return null;
  const w = matter(row, arms.materials), sword = arms.weapons[SWUNG_REFERENCE], sm = sword && matter(sword, arms.materials);
  if (!w || !sm) return null;
  const out = { push_pm: Number((1000n * w.turn + sm.turn - 1n) / sm.turn) };
  const ref = fam === "hafted" ? HAFTED_REFERENCE : SWUNG_REFERENCE, refRow = arms.weapons[ref];
  if (!refRow) return out;
  const refDef = refRow.hands >= 2 ? 2 : 1, rm = matter(arms.weapons[gripAttack(ref, 1, refDef)] || refRow, arms.materials);
  for (const kind of ["light", "heavy"]) {
    const refStored = arms.attacks[`${ref}/${gripAttack(kind, 1, refDef)}`];
    if (!refStored || !rm) continue;
    out[`${kind}-1h`] = { ...derive(fam, w, 1, refStored, rm, 1), wind_pm: windRatio(fam, w, 1, rm, 1) };
  }
  return out;
}
