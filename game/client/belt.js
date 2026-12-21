// Blood, slice 2: the bandage belt and the wrap, in the browser. Pure.
//
// The rolls hang at fixed slots on the hips (the server's `bandage::SLOT_MM`:
// right hip, front right, front left, small of the back, back right; clear
// of the left-hip and back sheaths), drawn as a small cream roll each.
// Holding O wraps (`wrap 1`, then `wrap-done 1` once the wrap's time has
// passed; `wrap-stop 1` when O is let go, or an attack or block abandons
// it); the server picks the wound and judges the time. While wrapping the
// body walks slowly and cannot run, dash or jump. A wound's bands (its
// `rolls`) are drawn as cream on its part's skin at its rows, reddened while
// it still drains.
window.Belt = (() => {
  const SLOT_MM = [[-160, 20, 0], [-90, 20, 105], [90, 20, 105], [0, 30, -115], [-110, 20, -95]];
  const SLOTS = SLOT_MM.length;
  // (loot: Ed 2026-12-21, healing items worn on the body) rolls picked up
  // past the belt's five hang in a band of loops round the waist, above
  // the belt: slots MORE_FIRST.. in the torso's frame (the server's
  // `bandage::MORE_FIRST`, `bandage::MORE_MM`)
  const MORE_FIRST = 48;
  const MORE_MM = [[35, 40, 110], [94, 40, 90], [124, 40, 50], [114, 40, -50], [68, 40, -70], [0, 40, -90], [-68, 40, -70], [-114, 40, -50], [-124, 40, 50], [-94, 40, 90], [-35, 40, 110]];
  const MOST = SLOTS + MORE_MM.length;
  // Every slot a roll may hang at, the belt's first.
  const ALL = [...Array(SLOTS).keys(), ...MORE_MM.map((_, k) => MORE_FIRST + k)];
  // Slot `slot`'s part ("hips" or "torso") and place (mm), or null.
  const slotAt = (slot) => (slot >= 0 && slot < SLOTS ? { part: "hips", mm: SLOT_MM[slot] } : slot >= MORE_FIRST && slot < MORE_FIRST + MORE_MM.length ? { part: "torso", mm: MORE_MM[slot - MORE_FIRST] } : null);
  const ROLL = "roll"; // the server's `bandage::ROLL`, a roll's weapon id
  const CREAM = [236, 226, 200], STAINED = [176, 52, 48];
  const OUT_MM = 45, UP_MM = 40; // the drawn roll off its slot (Belt.matrix)
  const AGAIN_MS = 400;
  // The drawn bodies' ids: DRAW + 5 × (body − 1) + slot, 900..909, clear of
  // every other drawn id (the bodies 1, 2; 100..107 the held and stowed
  // items; 110..149 the racks, Rack.BAR on; pieces from 1000).
  const DRAW = 900;
  const drawId = (body, slot) => DRAW + SLOTS * (body - 1) + slot; // after a wrap, O held starts another this much later

  // A roll's voxels (part 0, x, y, z, rgb), centred: a little cylinder of
  // three rings of five, about 60 mm across and tall at 20 mm voxels.
  function model() {
    const out = [];
    for (let y = -1; y <= 1; y++) for (const [x, z] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) out.push({ part: 0, x, y, z, rgb: y === 0 ? CREAM : CREAM.map((c) => c - 14) });
    return out;
  }

  // Slot `slot`'s world matrix on a body posed by `bones` (its rig's hips
  // bone; column-major, metres) into `out`; null when it cannot be had.
  function matrix(rig, bones, slot, out) {
    const where = slotAt(slot), at = where && where.mm;
    if (!at || !rig || !bones) return null;
    const bone = rig.parts.findIndex((p) => p.id === where.part);
    if (bone < 0) return null;
    const o = 16 * bone;
    // (the server's slot is where the roll touches the skin; it is drawn
    // OUT_MM further out from the hips' axis and UP_MM higher, so it hangs
    // on the belt rather than in the body)
    const r = Math.hypot(at[0], at[2]) || 1;
    const p = [at[0] + (at[0] / r) * OUT_MM, at[1] + UP_MM, at[2] + (at[2] / r) * OUT_MM];
    out = out || new Float32Array(16);
    for (let i = 0; i < 12; i++) out[i] = bones[o + i];
    for (let k = 0; k < 3; k++) out[12 + k] = bones[o + 12 + k] + (bones[o + k] * p[0] + bones[o + 4 + k] * p[1] + bones[o + 8 + k] * p[2]) / 1000;
    out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
    return out;
  }

  // The wrap's time (ms) for `hands` working hands, from the tuning values
  // (`bandage.wrap_ms`, `bandage.one_hand_pm`, thousandths).
  function wrapMs(values, hands) {
    const v = (k, d) => (values && Number.isFinite(values[k]) ? values[k] / 1000 : d);
    const ms = v("bandage.wrap_ms", 2500), one = v("bandage.one_hand_pm", 1600);
    return hands >= 2 ? ms : (ms * one) / 1000;
  }

  // Whether body `body` has anything to wrap as the browser knows it: a roll
  // on its belt (`belt`: its [{ item, slot }]) and a wound that drains and
  // is not the heart (Net's wounds, `rolls` < what it needs is the server's
  // to judge).
  function canWrap(wounds, belt, body) {
    if (!belt || !belt.length) return false;
    for (const w of wounds) if (w.body === body && w.drain > 0 && !w.core && !w.plugged) return true; // (the bow, slice 3: not one an arrow plugs)
    return false;
  }

  const create = () => ({ since: null, done: false, at: -Infinity });

  // One frame of the wrap: `held` (O down), `can` (canWrap, not locked),
  // `abandon` (an attack or block pressed), `now` (ms), `ms` (wrapMs),
  // `pick` (the TAB doll, bodies 5: the wound's seq held on, else
  // undefined: the server's choice). Returns the line to send now or null;
  // `w.since` is set while wrapping; a changed pick stops the wrap.
  function frame(w, { held, can, abandon, now, ms, pick }) {
    const at = Number.isInteger(pick) ? ` ${pick}` : "";
    if (w.since !== null) {
      if (!held || abandon || !can || pick !== w.pick) { w.since = null; return "wrap-stop 1"; }
      if (now - w.since >= ms) { w.since = null; w.at = now; return `wrap-done 1${at}`; }
      return null;
    }
    if (held && can && !abandon && now - w.at >= AGAIN_MS) { w.since = now; w.pick = pick; return `wrap 1${at}`; }
    return null;
  }

  // How far the wrap is, 0..1 (null when not wrapping).
  const progress = (w, now, ms) => (w.since === null ? null : Math.min(1, (now - w.since) / Math.max(1, ms)));

  // A movement sample while wrapping: a slow walk (`walk` m/s × `walkPm`
  // thousandths), no run, dash or jump.
  function moveInput(sample, walk, walkPm = 400) {
    const was = sample.cap === undefined ? Infinity : sample.cap;
    return { ...sample, walk: true, boost: null, jump: false, cap: Math.min(was, (walk * walkPm) / 1000) };
  }

  // The bands to draw on body `body`: [{ part, y, red }] for each of its
  // wounds with rolls tied (red while it still drains), from Net's wounds.
  function bands(wounds, body) {
    const out = [];
    for (const w of wounds) if (w.body === body && w.rolls > 0) out.push({ part: w.part, y: w.cell[1], red: w.drain > 0 });
    return out;
  }

  return { DRAW, drawId, SLOT_MM, SLOTS, MORE_FIRST, MOST, ALL, slotAt, ROLL, CREAM, STAINED, model, matrix, wrapMs, canWrap, create, frame, progress, moveInput, bands };
})();
