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
//   (slice 4) Creature.slowOf(kind, tuning, pm) → how deep into its slowing
//     a body of `kind` with fluid `pm` (thousandths of full) is: 0 at or
//     above its line (`slows`, the automaton's `auto.slow_pm`) to 1 at
//     none left; 0 for a kind that does not slow
//   (slice 4) the automaton's row: `slots` (a colour per further tissue
//     slot: its linkage, pump, tank, gear train), `oil` (its drops are oil:
//     near black, landing in Paint's oil look, never drying), `slows`
//   (creatures 6) `flush`: its plate is its own shell, flush with its
//     body, shaded as the body's surface (Voxels.exposed's `look.under`)
//
//   (slice 5, design 10.2) the flags the clone's mind reads, every one
//   "as a man" on the human's row (so a man's clone is today's):
//     `fears` (Feet goes "evade" and "helpless" for hurt; Cower flees,
//     cowers and pleads), `bandages` (Mend wraps), `dresses` (Dress goes
//     to its stand: not a skeleton, which wears nothing made for a man,
//     nor an automaton, bolted in its works plate), `breathes` (Hazard
//     leaves smoke), `fire` and `water`: how Hazard saves it, "save" (a
//     man's: to water, off the fire, rolling; out of deep water, putting
//     down or shedding what sinks it), "walk" (the automaton's: it walks
//     off the fire, never to water; it walks the bottom out of deep water
//     and never sheds) or "none" (the undead's and the skeleton's: it
//     feels nothing and cannot drown)
//   (slice 5, design 11) the readout's words: `words` { slot → the
//     tissue's word in the report: an automaton's "core", "pump", "oil
//     line", a skeleton's "core" and "bone" } (null: a man's), `ended`
//     { death cause → how it ended: "Its core was smashed." } (null: a
//     man's, Mortal.cause); Readout reads `oil`, `dark` and the name for
//     the clone's log
//   Creature.mind(kind) → { fears, bandages, dresses, breathes, fire,
//     water }: the flags alone, what Bout.view's `self.kind` carries
//   Creature.word(kind, slot) → the slot's word for the kind, or null (a
//     man's, the readout's own)
//   Creature.who(kind, form) → "man", "woman", "orc", "undead woman", …;
//     Creature.a(kind, form) → the same with its article ("You face an
//     orc.", the death screen's killer)
window.Creature = (() => {
  const HUMAN = 0, ORC = 1, UNDEAD = 2, SKELETON = 3, AUTOMATON = 4, DOG = 5, DEER = 6, CRAB = 7;
  // tissue slots (the server's Tissue order, Voxels.COLORS')
  const SKIN = 0, MUSCLE = 2, BONE = 3, NERVE = 4, BRAIN = 5, HEART = 6, LUNG = 7, GUT = 8, EYE_LEFT = 10, EYE_RIGHT = 11, ARTERY = 12;
  // a living body's flags
  const LIVING = { muscle: null, sore: true, tires: true, dark: false, ooze: null, fears: true, bandages: true, fluid: true, bone: null, core: null, glow: null, slots: null, oil: false, slows: null, dresses: true, breathes: true, fire: "save", water: "save", words: null, ended: null };
  // (slice 5) the flags of a thing that feels nothing and cannot drown
  const DEATHLESS = { fears: false, bandages: false, breathes: false, fire: "none", water: "none" };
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
    [UNDEAD]: { kind: UNDEAD, name: "undead", a: "an undead", hide: false, skin: [150, 158, 132], muscle: [110, 52, 48], eyes: [196, 196, 182], scar: [176, 180, 162], sore: false, tires: false, dark: true, ooze: "undead.ooze_pm", fluid: true, bone: null, core: null, glow: null, slots: null, oil: false, slows: null, dresses: true, ...DEATHLESS,
      words: null, ended: { brain: "Its skull was crushed.", head: "Its head came off." } },
    // (design 7.2) old bone, a little yellowed (its joints' caps drawn as
    // its bone, so `skin` is the bone too); its core and its eyes glow; no
    // fluid, so no drops; no sore red; it never tires (open question 1, as
    // guessed); it neither fears nor bandages
    // (slice 5) it wears nothing made for a man (no stand); it neither
    // fears, bandages, breathes nor saves itself from fire or water
    [SKELETON]: { kind: SKELETON, name: "skeleton", a: "a skeleton", hide: false, skin: [226, 218, 196], muscle: null, eyes: CORE, scar: null, sore: false, tires: false, dark: false, ooze: null, fluid: false, bone: [226, 218, 196], core: CORE, glow: [BRAIN, EYE_LEFT, EYE_RIGHT], slots: null, oil: false, slows: null, dresses: false, ...DEATHLESS,
      words: { [BONE]: "bone", [BRAIN]: "core", [SKIN]: "bone", [EYE_LEFT]: "eye light", [EYE_RIGHT]: "eye light" },
      ended: { brain: "The light behind its ribs went out." } },
    // (design 8.2) an iron frame (its joints' caps drawn as its frame;
    // creatures 6: a gunmetal a shade darker than its pale shell, so its
    // ball joints read as balls, not holes),
    // brass works and oil lines, its core brass with a warm glow and its
    // lenses lit the same; its oil near black, never drying (Paint's oil
    // look); it slows below `auto.slow_pm` of its oil; it never tires (it
    // runs down by its oil: open question 1), fears or bandages
    [AUTOMATON]: { kind: AUTOMATON, name: "automaton", a: "an automaton", hide: false, skin: [112, 114, 124], muscle: [160, 128, 70], eyes: [255, 196, 96], scar: null, sore: false, tires: false, dark: false, ooze: null, fears: false, bandages: false, fluid: true, bone: [112, 114, 124], core: [230, 170, 70], glow: [BRAIN, EYE_LEFT, EYE_RIGHT], slots: { [NERVE]: [120, 96, 56], [HEART]: [138, 104, 58], [LUNG]: [96, 92, 84], [GUT]: [150, 120, 64] }, oil: true, slows: "auto.slow_pm", flush: true,
      // (slice 5) bolted in its works plate (no stand); it walks out of
      // fire (its oil burns), not to water, and walks the bottom out of
      // deep water, never shedding
      dresses: false, fears: false, bandages: false, breathes: false, fire: "walk", water: "walk",
      words: { [BONE]: "frame", [MUSCLE]: "works", [NERVE]: "linkage", [BRAIN]: "core", [HEART]: "pump", [LUNG]: "oil tank", [GUT]: "gear train", [ARTERY]: "oil line", [EYE_LEFT]: "lens", [EYE_RIGHT]: "lens" },
      ended: { brain: "Its core was smashed.", bled: "Its oil ran out. It seized." } },
    // (beasts, slice 1) a dog: a man's living flags, its coat a grizzled
    // grey-brown and its eyes dark; no hands, so no bandages, and nothing
    // made for a man to wear; held in its stance (`stance`)
    [DOG]: { kind: DOG, name: "dog", a: "a dog", hide: true, skin: [124, 108, 88], eyes: [44, 32, 24], scar: [168, 150, 128], ...LIVING, bandages: false, dresses: false, beast: true, bites: true,
      words: { [SKIN]: "coat" } },
    // (beasts, slice 5) a deer: the dog's flags, a tawny coat; prey, it
    // has no bite (`bites` unset), held in the same stance
    [DEER]: { kind: DEER, name: "deer", a: "a deer", hide: true, skin: [158, 116, 72], eyes: [30, 22, 16], scar: [186, 150, 112], ...LIVING, bandages: false, dresses: false, beast: true,
      words: { [SKIN]: "coat" } },
    // (creature lab, slice 2) the giant crab: a body of its own parts
    // (`plan`: Plans), coloured by its file, its blood blue; its words are
    // its materials', by the tissue each keeps the rules of (plan.rs `slots`)
    [CRAB]: { kind: CRAB, name: "giant crab", a: "a giant crab", hide: true, skin: [107, 58, 48], eyes: null, scar: null, ...LIVING, sore: false, bandages: false, dresses: false, breathes: false, plan: true, blood: [40, 84, 150],
      words: { 1: "film", [MUSCLE]: "meat", [BONE]: "shell", [HEART]: "heart", [LUNG]: "gill", [GUT]: "curd", 13: "craw", 15: "lymph", 17: "belly plate" } },
  };
  const KINDS = [[HUMAN, "man"], [ORC, "orc"], [UNDEAD, "undead"], [SKELETON, "skeleton"], [AUTOMATON, "automaton"], [DOG, "dog"], [DEER, "deer"], [CRAB, "giant crab"]];
  // (beasts, slice 1) The dog's stance: the server's `dog::STANCE`, the
  // same numbers (degrees here, centidegrees there), the root tipped face
  // down a quarter turn (`pitch`, rad) and lifted onto its paws (`lift`,
  // m). Its voxels are sculpted in exactly this pose, so it is drawn,
  // struck and cut in it.
  const DOG_STANCE = {
    angles: {
      "upper-left-arm": [90, -12, 0], "upper-right-arm": [90, -12, 0],
      "lower-left-arm": [0], "lower-right-arm": [0], "left-hand": [0, 0], "right-hand": [0, 0], "left-fingers": [0], "right-fingers": [0],
      "left-leg": [110, 0, 0], "right-leg": [110, 0, 0], "left-knee": [75], "right-knee": [75], "left-foot": [-35, 0], "right-foot": [-35, 0],
      "neck": [0, 20, 0], "head": [0, 30, 0], "torso": [0, 0, 0],
    },
    pitch: 1.571, lift: 0.74,
  };
  // The stance a body of `kind` is held in, or null (it moves as a man).
  const stance = (kind) => (row(kind).kind === DOG || row(kind).kind === DEER ? DOG_STANCE : null); // (slice 5: the deer's sculpt is on the dog's stance)
  // Holds the angle set `a` (Rig.zero's) in `kind`'s stance; false for a
  // kind with none. (slice 2) `gait`, when given: { stride (m walked),
  // speed (m/s), wiggle (0..1: glad), t (s), lunge (0..1: a bite's),
  // feed (0..1: its head down, slice 5) }
  // moves the stance with it.
  function hold(kind, a, gait) {
    const st = stance(kind);
    if (!st) return false;
    for (const key in a) {
      if (!a[key] || typeof a[key] !== "object") continue;
      const v = st.angles[key];
      for (let k = 0; k < a[key].length; k++) a[key][k] = v ? v[k] || 0 : 0;
    }
    a.lift = st.lift; a.pitch = st.pitch; a.roll = 0;
    if (gait) trot(a, gait);
    return true;
  }
  // (beasts, slice 2) The trot: the diagonal pairs (front left with hind
  // right) swing together, half a stride apart, `STRIDE_M` a stride; the
  // swing grows with its speed, and a paw coming forward is lifted. The
  // root is tipped face down, so a shoulder's or hip's flex past 90 brings
  // its paw forward; the stance's hip (110) is the hip's limit, so a hind
  // leg swings back from it and comes forward to it, its knee bent further
  // as it comes. A front paw comes up by its elbow (Rig's "forearm swings
  // forward"). Glad (`wiggle`), the waist's side bend (about the body's z,
  // up in the world) swings its hind end.
  const FEED_NECK_DEG = 35, FEED_HEAD_DEG = 60, FEED_FRONT_DEG = 14, FEED_DROP = 0.1;
  const LUNGE_DEG = 18, LUNGE_DROP = 0.06, STRIDE_M = 1.1, FRONT_DEG = 22, HIND_DEG = 18, ELBOW_DEG = 30, KNEE_DEG = 30, WIGGLE_DEG = 12;
  function trot(a, g) {
    const amount = Math.min(1, Math.max(0, (g.speed || 0) / 1.6));
    if (amount > 0.02) {
      const ph = ((g.stride || 0) / STRIDE_M) * 2 * Math.PI;
      for (const [side, off] of [["left", 0], ["right", Math.PI]]) {
        const f = ph + off, h = ph + off + Math.PI; // (its hind leg, the other pair)
        const up = a[`upper-${side}-arm`], low = a[`lower-${side}-arm`], hip = a[`${side}-leg`], knee = a[`${side}-knee`];
        if (up) up[0] += amount * FRONT_DEG * Math.sin(f);
        if (low) low[0] += amount * ELBOW_DEG * Math.max(0, Math.cos(f));
        if (hip) hip[0] += amount * HIND_DEG * (Math.sin(h) - 1);
        if (knee) knee[0] += amount * KNEE_DEG * Math.max(0, Math.cos(h));
      }
    }
    // (slice 3) a bite's lunge: its front reaches forward and it drops
    // onto its forelegs
    const l = Math.min(1, Math.max(0, g.lunge || 0));
    if (l > 0) {
      for (const side of ["left", "right"]) if (a[`upper-${side}-arm`]) a[`upper-${side}-arm`][0] += l * LUNGE_DEG;
      a.lift -= l * LUNGE_DROP;
    }
    // (slice 5) feeding: its head down to what lies before it, the neck
    // and head bowed to their limits, its forelegs spread a little and
    // its front dropped
    const fd = Math.min(1, Math.max(0, g.feed || 0));
    if (fd > 0) {
      if (a.neck) a.neck[1] -= fd * FEED_NECK_DEG;
      if (a.head) a.head[1] -= fd * FEED_HEAD_DEG;
      for (const side of ["left", "right"]) if (a[`upper-${side}-arm`]) a[`upper-${side}-arm`][0] += fd * FEED_FRONT_DEG;
      a.lift -= fd * FEED_DROP;
    }
    const w = Math.min(1, Math.max(0, g.wiggle || 0));
    if (w > 0 && a.torso) a.torso[2] += w * WIGGLE_DEG * Math.sin((g.t || 0) * 2 * Math.PI * 2.5);
  }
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
    if (r.slots) for (const [slot, rgb] of Object.entries(r.slots)) out[Number(slot)] = rgb.slice();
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
  // (slice 4) how deep into its slowing: 0 at its line, 1 at none left
  function slowOf(kind, tuning, pm) {
    const key = row(kind).slows;
    if (!key || !Number.isFinite(pm)) return 0;
    const line = tuning && Number.isFinite(Number(tuning[key])) ? Number(tuning[key]) / 1000 : 500;
    if (!(line > 0) || pm >= line) return 0;
    return Math.min(1, Math.max(0, (line - pm) / line));
  }
  // (slice 5) the flags the clone's mind reads (Bout.view's `self.kind`)
  function mind(kind) {
    const r = row(kind);
    return { kind: r.kind, fears: r.fears !== false, bandages: r.bandages !== false, dresses: r.dresses !== false, breathes: r.breathes !== false, fire: r.fire || "save", water: r.water || "save" };
  }
  // (slice 5) who a body of `kind` and `form` (1 a woman) is in words:
  // "woman" for a human or undead woman ("an undead woman"), else its
  // kind's name; `a` with its article
  const who = (kind, form = 0) => (form === 1 ? (row(kind).kind === UNDEAD ? "undead woman" : "woman") : row(kind).name);
  const a = (kind, form = 0) => { const w = who(kind, form); return `${/^[aeiou]/.test(w) ? "an" : "a"} ${w}`; };
  const word = (kind, slot) => (row(kind).words && row(kind).words[slot]) || null;
  return { HUMAN, ORC, UNDEAD, SKELETON, AUTOMATON, DOG, DEER, CRAB, KINDS, stance, hold, row, palette, scar, oozeOf, glow, slowOf, mind, word, who, a };
})();
