// Creatures (docs/superpowers/specs/2026-12-07-creatures-design.md, 3.8):
// the page's kind rows. The server's `kind` frame says each body's kind and
// form (Net's `kind` message, main.js's bodyKinds); this says how a kind is
// drawn and named. The human's row changes nothing: its palette is
// Voxels.COLORS exactly, so a man and a woman are drawn as before.
//
//   Creature.HUMAN, ORC, UNDEAD, SKELETON    the kinds (the server's creature.rs)
//   Creature.row(kind) → { name, a, hide, skin, muscle, eyes, scar, sore,
//     tires, dark, ooze, fears, bandages, fluid, bone, core, glow }
//                                            (unknown: the human's; `a`
//     the words that name one, `hide` its skin told as a hide in the
//     report; slice 2: `sore` whether the skin by a cut reddens, `tires`
//     whether its wind is spent (Wind.setTireless), `dark` whether its
//     blood lands dark (Paint's tacky look), `ooze` the knob its wounds
//     drain at (per mille of a man's; null a man's), and the flags the
//     clone's mind will read in slice 5: `fears`, `bandages`; slice 3:
//     `fluid` false for a kind with none (no drops, no blood frame row),
//     `bone` and `core` its bone's and its Brain slot's colours, `glow` the
//     tissue slots drawn unlit at their own colour, Voxels.exposed's)
//   Creature.palette(kind, base) → base with the kind's colours, or null
//     for a kind drawn in `base` itself (the human)
//   Creature.scar(kind) → its scar's colour, or null (Voxels.SCAR_RGB)
//   Creature.oozeOf(kind, tuning, pm) → its wounds' share of a man's drops
//     (0..1), 0 once its blood (`pm`, thousandths of full) is gone, 0 always
//     for a kind with no fluid (the skeleton); null for a kind that bleeds
//     as a man does (Blood.emit)
//   Creature.glow(kind) → the tissue slots it draws glowing, or null
//   Creature.KINDS → [[kind, name]] the kinds the ` menu can pin on a body
//
// Slices 4 and 5 add the automaton's row here, and every kind's slot names
// for the readout (section 11).
window.Creature = (() => {
  const HUMAN = 0, ORC = 1, UNDEAD = 2, SKELETON = 3;
  // tissue slots (the server's Tissue order, Voxels.COLORS')
  const SKIN = 0, MUSCLE = 2, BONE = 3, BRAIN = 5, EYE_LEFT = 10, EYE_RIGHT = 11, ARTERY = 12;
  // a living body's flags
  const LIVING = { muscle: null, sore: true, tires: true, dark: false, ooze: null, fears: true, bandages: true, fluid: true, bone: null, core: null, glow: null };
  // (slice 3, design 7.2) the skeleton's core and the lights in its
  // sockets: a pale blue-white, unlit
  const CORE = [150, 220, 255];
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
    [UNDEAD]: { kind: UNDEAD, name: "undead", a: "an undead", hide: false, skin: [150, 158, 132], muscle: [110, 52, 48], eyes: [196, 196, 182], scar: [176, 180, 162], sore: false, tires: false, dark: true, ooze: "undead.ooze_pm", fears: false, bandages: false, fluid: true, bone: null, core: null, glow: null },
    // (design 7.2) old bone, a little yellowed (its joints' caps drawn as
    // its bone, so `skin` is the bone too); its core and its eyes glow; no
    // fluid, so no drops; no sore red; it never tires (open question 1, as
    // guessed); it neither fears nor bandages
    [SKELETON]: { kind: SKELETON, name: "skeleton", a: "a skeleton", hide: false, skin: [226, 218, 196], muscle: null, eyes: CORE, scar: null, sore: false, tires: false, dark: false, ooze: null, fears: false, bandages: false, fluid: false, bone: [226, 218, 196], core: CORE, glow: [BRAIN, EYE_LEFT, EYE_RIGHT] },
  };
  const KINDS = [[HUMAN, "man"], [ORC, "orc"], [UNDEAD, "undead"], [SKELETON, "skeleton"]];
  const row = (kind) => ROWS[kind] || ROWS[HUMAN];
  // The palette a body of `kind` is drawn in: `base` (Voxels.COLORS) with
  // the kind's own colours over it; null for a kind with none (drawn in
  // `base` itself, exactly as before).
  function palette(kind, base) {
    const r = row(kind);
    if (!r.skin && !r.eyes && !r.muscle && !r.bone && !r.core) return null;
    const out = base.map((c) => c.slice());
    if (r.skin) out[SKIN] = r.skin.slice();
    if (r.bone) out[BONE] = r.bone.slice();
    if (r.core) out[BRAIN] = r.core.slice();
    if (r.muscle) { out[MUSCLE] = r.muscle.slice(); out[ARTERY] = r.muscle.slice(); }
    if (r.eyes) { out[EYE_LEFT] = r.eyes.slice(); out[EYE_RIGHT] = r.eyes.slice(); }
    return out;
  }
  const scar = (kind) => (row(kind).scar ? row(kind).scar.slice() : null);
  // (slice 2) its wounds' share of a man's drops: the ooze knob (thousandths
  // of per mille, as the tuning frame has it), none once its blood is gone
  function oozeOf(kind, tuning, pm) {
    if (row(kind).fluid === false) return 0;
    const key = row(kind).ooze;
    if (!key) return null;
    if (Number.isFinite(pm) && pm <= 0) return 0;
    const v = tuning && Number.isFinite(Number(tuning[key])) ? Number(tuning[key]) / 1e6 : 0.3;
    return Math.min(1, Math.max(0, v));
  }
  const glow = (kind) => (row(kind).glow ? row(kind).glow.slice() : null);
  return { HUMAN, ORC, UNDEAD, SKELETON, KINDS, row, palette, scar, oozeOf, glow };
})();
