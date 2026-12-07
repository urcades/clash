// Creatures (docs/superpowers/specs/2026-12-07-creatures-design.md, 3.8):
// the page's kind rows. The server's `kind` frame says each body's kind and
// form (Net's `kind` message, main.js's bodyKinds); this says how a kind is
// drawn and named. The human's row changes nothing: its palette is
// Voxels.COLORS exactly, so a man and a woman are drawn as before.
//
//   Creature.HUMAN, ORC, UNDEAD              the kinds (the server's creature.rs)
//   Creature.row(kind) → { name, a, hide, skin, muscle, eyes, scar, sore,
//     tires, dark, ooze, fears, bandages }   (unknown: the human's; `a`
//     the words that name one, `hide` its skin told as a hide in the
//     report; slice 2: `sore` whether the skin by a cut reddens, `tires`
//     whether its wind is spent (Wind.setTireless), `dark` whether its
//     blood lands dark (Paint's tacky look), `ooze` the knob its wounds
//     drain at (per mille of a man's; null a man's), and the flags the
//     clone's mind will read in slice 5: `fears`, `bandages`)
//   Creature.palette(kind, base) → base with the kind's colours, or null
//     for a kind drawn in `base` itself (the human)
//   Creature.scar(kind) → its scar's colour, or null (Voxels.SCAR_RGB)
//   Creature.oozeOf(kind, tuning, pm) → its wounds' share of a man's drops
//     (0..1), 0 once its blood (`pm`, thousandths of full) is gone; null for
//     a kind that bleeds as a man does (Blood.emit)
//   Creature.KINDS → [[kind, name]] the kinds the ` menu can pin on a body
//
// Slices 3 to 5 add the skeleton's and the automaton's rows here: their
// colours per slot (the core's glow), their slot names for the readout
// (section 11), their fluid's look.
window.Creature = (() => {
  const HUMAN = 0, ORC = 1, UNDEAD = 2;
  // tissue slots (the server's Tissue order, Voxels.COLORS')
  const SKIN = 0, MUSCLE = 2, EYE_LEFT = 10, EYE_RIGHT = 11, ARTERY = 12;
  // a living body's flags
  const LIVING = { muscle: null, sore: true, tires: true, dark: false, ooze: null, fears: true, bandages: true };
  const ROWS = {
    [HUMAN]: { kind: HUMAN, name: "man", a: "a man", hide: false, skin: null, eyes: null, scar: null, ...LIVING },
    // (design 5.2) olive green, its scar paler; its eyes its skin shaded
    // darker, as a man's are; its bruises a man's, mixed from the green
    // (Voxels mixes a bruise from the skin's own colour)
    [ORC]: { kind: ORC, name: "orc", a: "an orc", hide: true, skin: [112, 140, 78], eyes: [70, 84, 46], scar: [150, 168, 120], ...LIVING },
    // (design 6.2) grey-green skin, darker in the hollows by the AO as it
    // is; dull brown-red flesh; milky eyes; its scar its skin, paler; no
    // sore red by its cuts (dead flesh does not redden); its blood dark and
    // oozing (`undead.ooze_pm`), never pulsing; it never tires (open
    // question 1, as guessed); it neither fears nor bandages
    [UNDEAD]: { kind: UNDEAD, name: "undead", a: "an undead", hide: false, skin: [150, 158, 132], muscle: [110, 52, 48], eyes: [196, 196, 182], scar: [176, 180, 162], sore: false, tires: false, dark: true, ooze: "undead.ooze_pm", fears: false, bandages: false },
  };
  const KINDS = [[HUMAN, "man"], [ORC, "orc"], [UNDEAD, "undead"]];
  const row = (kind) => ROWS[kind] || ROWS[HUMAN];
  // The palette a body of `kind` is drawn in: `base` (Voxels.COLORS) with
  // the kind's own colours over it; null for a kind with none (drawn in
  // `base` itself, exactly as before).
  function palette(kind, base) {
    const r = row(kind);
    if (!r.skin && !r.eyes && !r.muscle) return null;
    const out = base.map((c) => c.slice());
    if (r.skin) out[SKIN] = r.skin.slice();
    if (r.muscle) { out[MUSCLE] = r.muscle.slice(); out[ARTERY] = r.muscle.slice(); }
    if (r.eyes) { out[EYE_LEFT] = r.eyes.slice(); out[EYE_RIGHT] = r.eyes.slice(); }
    return out;
  }
  const scar = (kind) => (row(kind).scar ? row(kind).scar.slice() : null);
  // (slice 2) its wounds' share of a man's drops: the ooze knob (thousandths
  // of per mille, as the tuning frame has it), none once its blood is gone
  function oozeOf(kind, tuning, pm) {
    const key = row(kind).ooze;
    if (!key) return null;
    if (Number.isFinite(pm) && pm <= 0) return 0;
    const v = tuning && Number.isFinite(Number(tuning[key])) ? Number(tuning[key]) / 1e6 : 0.3;
    return Math.min(1, Math.max(0, v));
  }
  return { HUMAN, ORC, UNDEAD, KINDS, row, palette, scar, oozeOf };
})();
