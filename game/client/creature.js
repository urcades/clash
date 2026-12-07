// Creatures (docs/superpowers/specs/2026-12-07-creatures-design.md, 3.8):
// the page's kind rows. The server's `kind` frame says each body's kind and
// form (Net's `kind` message, main.js's bodyKinds); this says how a kind is
// drawn and named. The human's row changes nothing: its palette is
// Voxels.COLORS exactly, so a man and a woman are drawn as before.
//
//   Creature.HUMAN, ORC                      the kinds (the server's creature.rs)
//   Creature.row(kind) → { name, a, hide, skin, eyes, scar }   (unknown:
//     the human's; `a` the words that name one, `hide` its skin told as a
//     hide in the report)
//   Creature.palette(kind, base) → base with the kind's colours, or null
//     for a kind drawn in `base` itself (the human)
//   Creature.scar(kind) → its scar's colour, or null (Voxels.SCAR_RGB)
//
// Slices 2 to 5 add the undead's, the skeleton's and the automaton's rows
// here: their colours per slot (muscle, eyes, the core's glow), their slot
// names for the readout (section 11), the fluid's look, and the flags the
// clone's mind reads (fears, bandages; section 10).
window.Creature = (() => {
  const HUMAN = 0, ORC = 1;
  // tissue slots (the server's Tissue order, Voxels.COLORS')
  const SKIN = 0, EYE_LEFT = 10, EYE_RIGHT = 11;
  const ROWS = {
    [HUMAN]: { kind: HUMAN, name: "man", a: "a man", hide: false, skin: null, eyes: null, scar: null },
    // (design 5.2) olive green, its scar paler; its eyes its skin shaded
    // darker, as a man's are; its bruises a man's, mixed from the green
    // (Voxels mixes a bruise from the skin's own colour)
    [ORC]: { kind: ORC, name: "orc", a: "an orc", hide: true, skin: [112, 140, 78], eyes: [70, 84, 46], scar: [150, 168, 120] },
  };
  const row = (kind) => ROWS[kind] || ROWS[HUMAN];
  // The palette a body of `kind` is drawn in: `base` (Voxels.COLORS) with
  // the kind's own colours over it; null for a kind with none (drawn in
  // `base` itself, exactly as before).
  function palette(kind, base) {
    const r = row(kind);
    if (!r.skin && !r.eyes) return null;
    const out = base.map((c) => c.slice());
    if (r.skin) out[SKIN] = r.skin.slice();
    if (r.eyes) { out[EYE_LEFT] = r.eyes.slice(); out[EYE_RIGHT] = r.eyes.slice(); }
    return out;
  }
  const scar = (kind) => (row(kind).scar ? row(kind).scar.slice() : null);
  return { HUMAN, ORC, row, palette, scar };
})();
