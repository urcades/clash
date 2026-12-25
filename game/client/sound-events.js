// Sound, layer 1: the description of each audible event, in plain facts
// (docs/superpowers/specs/2026-11-17-sound-design.md). Pure: no Web Audio,
// nothing kept. The voice (Sound, sound.js) turns a description into sound;
// replacing the voice never touches this file.
//
// Every description has `kind`, `pos` (world, metres), `by` (the body that
// made it, 0 for none) and `t` (ms, performance.now()), then its kind's
// facts. A fact not known at the call site today is null (or false), never
// guessed: later slices fill the same fields with truer values.
//
// It is raised from main.js's noiseAt, the one place noises are raised, so
// what is heard, what a blinded player sees as outlines and what the clone
// hears stay one set of events. The facts ride in noiseAt's trailing
// `detail` object, which Senses and Noise never see. (Two sounds are not
// noises and are played straight from main.js: a swing's whoosh as it is
// let go, and a body's own `voice`.)
//
// Slice 2 adds the pure pieces a blow's facts are made from in main.js:
// the tissue tally of a strike's voxel changes (tally, noteChange,
// notePiece, tissueOf), a part's state before the blow (census, peakOf,
// partState), its momentum (momentumOf), and a body's voice (cryOf,
// effortOf, voiceDue).
//
// Slices 3 and 4 add what met what (strikingPart, metPart, itemFacts: the
// part and material of an item that strikes or is met, read from its
// `arms` row; clashOf, clashMomentum), the weight on a foot (stepWeight)
// and of loose flesh (fleshGrams), and how a body went down and died
// (fallCause, deathOf).
//
// The extra layers add sound-only kinds (never noises: played straight
// from main.js's layersFrame): drip, withdraw, rustle, scrape, heartbeat,
// and the voice's whimper, shiver and pant and its cry shapes; with the
// pure timing each is driven by (due, bleed*, scrapeOf, strainOf, ease,
// muffleOf, heartDue, pleadDue, breathingDue, shapeOf).
//
// The sound pass, slice 2 (ranged) adds the bow's moments (bow), a throw's
// release (throw), a missile passing near (whiz) or meeting what is not a
// body (missile), a gun's reload (reload), an arrow pulled out (pull), all
// noises; the held kinds (HELD_KINDS: draw, windup, fly, loading,
// pulling), Sound.hold's; a missile's blow's facts (missile, armour,
// heldMet, through) and a shot's row facts (energy, barrel, long, auto).
//
// Slice 3 (melee and weapons) adds a weapon meeting the place (impact), an
// armour piece knocked loose (shed), a body shoved back (shove), a flail's
// chain wrapping (chain), a weapon's damage (damage), the anvil's hammer
// (anvil), all noises; the held flail (its chain's rattle and its spin's
// whirr) and whetstone (hone); a swing's row facts (length, weight, style,
// thrust, speed), a blow's armour facts (dent, heavy, glance) and its
// finishing and stomping (down, stomp), and where a swap's thing goes or
// comes from (place).
//
// Slice 5 (the place) adds water (splash; held swim), ice (slip; held
// skid), fire (fire; held blaze and flame), the mechanisms (mech; held
// works) and the place's matter breaking and falling (break, rubble; held
// rush).
//
// Slice 6 (the ladder, the interface, handling, the sweep) adds the bell
// (bell), the terminal (terminal), gear handled (gear: the guard, the
// pack, the quiver, an arrow fetched, a piece put on, the stand), a stuck
// weapon wrenched free (wrench), a jump's take-off (jump), crouching
// (crouch) and retching (retch), all noises; the held charge (a swing
// held), handling (armour's straps, a pack's buckles, a reach into it),
// prying (an automaton's plate) and wheezing (a lung that does not fill).
window.SoundEvents = (() => {
  const KINDS = ["step", "swing", "blow", "clash", "fall", "drop", "swap", "breath", "voice", "drip", "withdraw", "rustle", "scrape", "heartbeat", "shot",
    // (the sound pass, slice 2: ranged) the bow's nock, loose, latch and
    // let-down; a throw's release; a missile passing near; a missile
    // meeting the place, a held thing or water; a gun's reload; an arrow
    // pulled out of a body
    "bow", "throw", "whiz", "missile", "reload", "pull",
    // (slice 3: melee and weapons) a weapon meeting a wall or the floor; an
    // armour piece knocked loose; a body shoved back; a flail's chain
    // wrapping a blade or a rim; a weapon chipped, marked or snapped; the
    // anvil's hammer
    "impact", "shed", "shove", "chain", "damage", "anvil",
    // (slice 4: bodies and voices) a body meeting the floor or a body (a
    // ragdoll's contact, a fall from a height); a body crushed under
    // falling matter; ribs or the skull breaking; a body going down,
    // rolling, crawling or rising
    "land", "crush", "crack", "move",
    // (slice 5: the place) a body or a thing going into water; a foot
    // slipping on ice; fire catching, flaring, lit, put out, oil spilt; a
    // mechanism starting or stopping; a block of the place cracked or
    // broken; fallen matter landing
    "splash", "slip", "fire", "mech", "break", "rubble",
    // (slice 6: the ladder and handling) the bell struck; the terminal
    // (opened, points banked or spent, a body re-formed); gear handled; a
    // stuck weapon wrenched free; a jump's take-off; crouching or rising
    // from it; a body retching
    "bell", "terminal", "gear", "wrench", "jump", "crouch", "retch"];
  // (slice 2) the held kinds (Sound.hold's, not noises): a bow's draw or a
  // crossbow's spanning, a throw's wind-up, a thrown thing's flight, a
  // revolver's rounds going in one by one, an arrow being pulled out
  const HELD_KINDS = ["draw", "windup", "fly", "loading", "pulling",
    // (slice 3) a flail carried (its chain's rattle) and spun (its whirr),
    // an edge drawn along the whetstone
    "flail", "hone",
    // (slice 4) a wound being bandaged; a skeleton's or an automaton's own
    // frame while it lives (its bones' rattle, its works' ticking and grinding)
    "wrap", "frame",
    // (slice 5) a body in water (wading, swimming, under, drowning); feet
    // skidding on ice; a fire burning (a block's or a body's); a small
    // flame (a torch carried, a hot blade, a thing held in a fire); a
    // mechanism moving; a large piece of the place falling
    "swim", "skid", "blaze", "flame", "works", "rush",
    // (slice 6) a swing held charging; armour strapped or a pack buckled or
    // reached into; a plate pried off; a lung that does not fill, wheezing
    "charge", "handle", "pry", "wheeze"];
  const CONTACTS = ["edge", "point", "blunt"];
  const PART_STATES = ["intact", "opened", "bone", "nearly"];
  // (extra layers) whimper and shiver: the pleading clone; pant: laboured
  // breathing that carries on at low wind
  const GESTURES = ["effort", "hit", "severed", "death", "whimper", "shiver", "pant"];
  // (slice 3) the materials an item's parts are made of, as the `arms`
  // frame names them (game/src/arms.rs), and "flesh" for a bare fist
  const MATERIALS = ["steel", "iron", "wood", "leather", "padding", "flesh"];
  // (the sound pass, slice 1: open lists) the matter of the place and of
  // things that are not weapons, passed through as themselves (the voice
  // hears each by its family: sound.js FAMILY): the place's classes
  // (Place's CLASSES: what a round meets), bone and glass, and the
  // place's own material names (game/models/place.txt, ring.txt)
  const MATTER = ["stone", "timber", "earth", "bone", "glass",
    "grass", "flag", "cobble", "ashlar", "rock", "plank", "ice", "rope", "cloth", "coal", "spikes", "floor", "wall"];
  const KNOWN = new Set([...MATERIALS, ...MATTER, "sawatsa"]); // (high jade: it rings as nothing else does)
  // (slice 1) who speaks: a creature's kind (Creature's row names, "woman"
  // for a human of form 1) and its sex; slice 4 gives each its own throat
  const SPEAKERS = ["man", "woman", "orc", "undead", "skeleton", "automaton"];
  const SEXES = ["male", "female"];
  // (slice 4) how a body went down, and how a death is voiced: a cry cut
  // off (the head taken) or a failing breath with a rattle
  const FALLS = ["dead", "unconscious", "legless"];
  // (the sound pass, slice 4) and deaths by cause: bled out (a long breath
  // going out, fading), drowned (choked gasps and bubbles), smoke (coughing
  // to a choke), burning (a cry breaking into gasps); a skeleton's or an
  // automaton's end is its frame's (collapse), not a voice
  const DEATH_STYLES = ["cut", "rattle", "bled", "drowned", "smoke", "burning", "collapse"];
  // (horizontal m/s above which a body's steps are a run when the call site
  // does not say (both bodies say: the clone's walk is the player's 2.8);
  // the voice's reading only, not a rule of the game)
  const RUN_SPEED = 2.5;
  // a `pieces` line's kind (Pieces.BODY, the limb kind, Pieces.ITEM) as what fell
  const DROPPED = { 0: "body", 1: "part", 2: "item" };

  const num = (v) => (Number.isFinite(v) ? v : null);
  const str = (v) => (typeof v === "string" && v ? v : null);
  // (the weapon metals ring as the one they are nearest: forge.rs METALS)
  const RINGS = { brass: "iron", bronze: "iron", "star-iron": "iron", "high-steel": "steel", mithril: "steel", adamantine: "steel" };
  const mat = (v) => (KNOWN.has(v) ? v : (Object.hasOwn(RINGS, v) && RINGS[v]) || null);
  const unit = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);

  // A footfall. running: the call site's word, else from `speed`; `foot`
  // left | right; `landing` (from a jump), `dashing`, `crouched`, `limp`
  // (the leg it limps on: left | right, null none); `drag` (this is the
  // limping foot: a scuff, not a tread); `weight` on the foot (1 a plain
  // step; stepWeight's unless said).
  function step(d) {
    const speed = num(d.speed);
    const foot = d.foot === "left" || d.foot === "right" ? d.foot : null;
    const limp = d.limp === "left" || d.limp === "right" ? d.limp : null;
    const f = {
      running: typeof d.running === "boolean" ? d.running : speed !== null && speed > RUN_SPEED,
      speed,
      foot,
      landing: !!d.landing,
      dashing: !!d.dashing,
      crouched: !!d.crouched,
      limp,
      drag: !!limp && foot === limp,
      // (the sound pass, slice 4) what the body carries on it (`load`, kg:
      // its worn armour's and its gear's burden), the armour it wears (plate
      // | mail | cloth), a `pack` on its back, the water over the foot
      // (`depth`, m: wading), and what walks (its creature)
      load: num(d.load) ?? 0,
      armour: ARMOURS.includes(d.armour) ? d.armour : null,
      pack: !!d.pack,
      depth: num(d.depth) ?? 0,
      creature: SPEAKERS.includes(d.creature) ? d.creature : null,
      // (weather, slice 3) the snow under the foot (`snow`, m) and how much
      // of it is packed (`packed`, 0..1: a trodden path squeaks)
      snow: num(d.snow) ?? 0,
      packed: unit(d.packed) ?? 0,
    };
    // (weather, slice 7) a pool of a liquid not water under the foot (the
    // grid's: blood | ooze | vomit | oil; said only when there is one), and
    // how deep it is (`poolDepth`, m)
    if (POOLS.includes(d.pool)) { f.pool = d.pool; f.poolDepth = num(d.poolDepth) ?? 0; }
    f.weight = num(d.weight) ?? stepWeight(f);
    return f;
  }
  // The weight a footfall puts down (1 a plain step): a landing from a
  // jump most, a dash's stamp, a crouched step, the good foot of a limp
  // (it takes the body) heavier; the limping foot itself lighter (dragged).
  function stepWeight(f) {
    let w = 1;
    if (f.landing) w *= 1.8;
    if (f.dashing) w *= 1.4;
    if (f.crouched) w *= 1.2;
    if (f.limp) w *= f.foot === f.limp ? 0.6 : 1.35;
    // (the sound pass, slice 4) armour's and the pack's weight: a body
    // carrying 25 kg puts half again as much down
    if (f.load > 0) w *= 1 + Math.min(1, f.load / 50);
    return Math.round(w * 1000) / 1000;
  }
  // A swing begun: the weapon (its row name), light or heavy, held to
  // charge, its windup (ms: the whoosh comes as the blade moves), its
  // charge so far. (later: the blade's speed, the attacker's wind)
  // (the sound pass, slice 3) and its row's facts: the weapon's `length`
  // (mm, its zones' reach), `weight` (g), `style` (how it is swung: blade,
  // blade2 (a great weapon in two hands), dagger, spear, spear1, fists,
  // shield, flail), `thrust` (it drives in point first: a push, not an arc),
  // `speed` (m/s: the tip's, its length swept over its active stage).
  const STYLES = ["blade", "blade2", "dagger", "spear", "spear1", "fists", "shield", "flail"];
  function swing(d) {
    return {
      weapon: str(d.weapon),
      stage: str(d.stage), // "windup" (the swing begun) | "active" (let go: the blade moves)
      heavy: !!d.heavy,
      held: !!d.held,
      windupMs: num(d.windupMs),
      charge: unit(d.charge),
      bladeSpeed: num(d.bladeSpeed),
      wind: num(d.wind),
      length: num(d.length),
      weight: num(d.weight),
      style: STYLES.includes(d.style) ? d.style : null,
      thrust: !!d.thrust,
      speed: num(d.speed),
    };
  }
  // A blow that landed: the weapon, how it met (`contact` edge | point |
  // blunt), its charge, whether it went into the player's own body (`own`:
  // rendered closer and duller); `momentum` at the start (the server's
  // whole units) and what was `left` of it, `stopped` (lodged in the body:
  // nothing left); the `tissue` tally (`tissueOf`: what it cut, by tissue,
  // and what it crushed; null when not known); the `part` it struck most
  // (its id) and that part's state before the blow, `partBefore` (intact
  // | opened | bone | nearly: `partState`); what came off: `severed` (the
  // main part of the piece, or "piece"), `pieceVoxels` and `pieceShare`
  // (of the struck body's voxels before the blow, 0..1).
  function blow(d) {
    const blunt = !!d.blunt || d.contact === "blunt";
    const contact = CONTACTS.includes(d.contact) ? d.contact : blunt ? "blunt" : null;
    const pieceVoxels = num(d.pieceVoxels);
    return {
      weapon: str(d.weapon),
      // (slice 3) the striking part's material and the weapon's weight (g)
      material: mat(d.material),
      weight: num(d.weight),
      blunt,
      contact,
      charge: unit(d.charge),
      own: !!d.own,
      momentum: num(d.momentum),
      left: num(d.left),
      stopped: !!d.stopped,
      tissue: d.tissue && typeof d.tissue === "object" ? { ...d.tissue } : null,
      part: str(d.part),
      partBefore: PART_STATES.includes(d.partBefore) ? d.partBefore : null,
      severed: str(d.severed) || (pieceVoxels > 0 ? "piece" : null),
      pieceVoxels: pieceVoxels > 0 ? pieceVoxels : 0,
      pieceShare: unit(d.pieceShare) ?? 0,
      // (the sound pass, slice 1) a round glancing off the place
      ricochet: !!d.ricochet,
      // (slice 4) what kind of body was struck: an automaton's cut spits
      // oil, an undead's oozes, a skeleton is dry bone
      creature: SPEAKERS.includes(d.creature) ? d.creature : null,
      // (slice 2) a missile's blow (arrow | bolt | round | thrown; null a
      // swing's); the armour the struck body wears (plate | mail | cloth:
      // most of its armour's cells; null none); `heldMet` it met a held
      // thing first (heard as it met: missile), `through` a round went on
      // through the matter it met (a plank)
      missile: MISSILES.includes(d.missile) ? d.missile : null,
      armour: ARMOURS.includes(d.armour) ? d.armour : null,
      heldMet: !!d.heldMet,
      through: !!d.through,
      // (slice 3) what the armour did where it was met (its voxels' changes
      // with the blow): `armourCut` cells of it cut through, `dent` cells
      // pushed in, `glance` nothing of it or the body changed (it turned
      // the blow); `heavy` thick plate (heavy or works plate); `down` the
      // struck body lay on the floor (a finishing blow: driven into it);
      // `stomp` a heel stamped down
      armourCut: num(d.armourCut) ?? 0,
      dent: num(d.dent) ?? 0,
      glance: !!d.glance,
      heavy: !!d.heavy,
      down: !!d.down,
      stomp: !!d.stomp,
      // (instant hits, slice 2) the blow was heard at contact, from what the
      // page saw: this, its reply's part, is only what the server's tally
      // adds (bone, crushing, lodged or through, a piece off)
      after: !!d.after,
    };
  }
  // (the sound pass, slice 1) A body's speaker facts from its Creature row
  // name (`name`: man, orc, undead, skeleton, automaton) and form (1 a
  // woman): { creature, sex }; a skeleton and an automaton have no sex.
  function speakerOf(name, form = 0) {
    const creature = SPEAKERS.includes(name) ? (name === "man" && form === 1 ? "woman" : name) : null;
    const sex = !creature || creature === "skeleton" || creature === "automaton" ? null : form === 1 ? "female" : "male";
    return { creature, sex };
  }
  // A body's own non-verbal voice (sound only: no noise for the clone's
  // ears or the outlines): `body` (its id), `speaker` player | clone (its
  // own pitch and throat), `gesture` effort (a swing let go) | hit (a blow
  // that hurt it) | severed (a piece of it came off), `intensity` 0..1,
  // `breathy` 0..1 (winded: more air than voice). An effort's `light` (a
  // light swing, neither held nor charged: the voice keeps most of those
  // quiet). A death's `style` (cut | rattle) and `cause` (the server's:
  // head | brain | heart, null not known).
  function voice(d) {
    return {
      body: Number.isInteger(d.body) ? d.body : null,
      speaker: d.speaker === "player" || d.speaker === "clone" ? d.speaker : null,
      // (the sound pass, slice 1) what kind of creature, and its sex (speakerOf)
      creature: SPEAKERS.includes(d.creature) ? d.creature : null,
      sex: SEXES.includes(d.sex) ? d.sex : null,
      gesture: GESTURES.includes(d.gesture) ? d.gesture : null,
      intensity: unit(d.intensity) ?? 0.5,
      // how badly hurt the body already is, 0..1 (strainOf without wind):
      // a cry from a maimed body is a scream
      hurt: unit(d.hurt) ?? 0,
      // (carry) how weak it has grown from blood lost, 0..1: a bled body's
      // cries come out thinner and quieter, not louder
      weak: unit(d.weak) ?? 0,
      breathy: unit(d.breathy) ?? 0,
      light: !!d.light,
      style: DEATH_STYLES.includes(d.style) ? d.style : null,
      cause: str(d.cause),
      // (extra layers) which of the gesture's shapes (shapeOf; null: the
      // first, slice 2's), and a pant's breath in (`inhale`) or out
      shape: Number.isInteger(d.shape) && d.shape >= 0 ? d.shape : null,
      inhale: !!d.inhale,
    };
  }
  // Two weapons met: the attacker's weapon, the outcome (parried | guarded
  // | met: a swing stopped on a weapon with no guard up), what the guard
  // took; (slice 3) `items` [the attacker's, the met one's], each as
  // itemFacts has it (its material where it met, which part, its length
  // and weight), `materials` theirs; `momentum` at the meeting (whole
  // units), `kept` (the share of it the attacker kept going, 0..1),
  // `beaten` (a guard knocked open or gone through: heavier, lower),
  // `through` (the blade went on past the met weapon), `bite` (an edge
  // bitten into a wooden shield). Whether an edge or a flat met is not
  // known to the browser and is not guessed.
  function clash(d) {
    const outcome = d.outcome === "parried" || d.outcome === "guarded" ? d.outcome : "met";
    const items = Array.isArray(d.items) ? d.items.map(item) : null;
    return {
      weapon: str(d.weapon),
      outcome,
      taken: num(d.taken),
      items,
      materials: items ? items.map((i) => i && i.material) : Array.isArray(d.materials) ? d.materials.map(mat) : null,
      momentum: num(d.momentum),
      kept: unit(d.kept),
      beaten: !!d.beaten && outcome !== "parried",
      through: !!d.through,
      bite: !!d.bite,
    };
  }
  // An item's facts as a clash, a drop or a swap carries them.
  function item(i) {
    if (!i || typeof i !== "object") return null;
    return { weapon: str(i.weapon), material: mat(i.material), part: str(i.part), length: num(i.length), weight: num(i.weight), shield: !!i.shield };
  }
  // A body went down: `cause` dead | unconscious | legless (fallCause), or
  // null not known.
  // (the sound pass, slice 4) heard as it meets the floor: the `speed` it
  // met it at (m/s; null not known), what it met (`on` floor | body |
  // water), the armour it wears, what it is (its creature).
  const ONTO = ["floor", "body", "water", "spikes"]; // (slice 6: spikes)
  function fall(d) {
    return { cause: FALLS.includes(d.cause) ? d.cause : null, speed: num(d.speed), on: ONTO.includes(d.on) ? d.on : null,
      armour: ARMOURS.includes(d.armour) ? d.armour : null, creature: SPEAKERS.includes(d.creature) ? d.creature : null };
  }
  // A loose piece came down: what it is (body | part | item, from the
  // pieces line's kind or said), the item's name; (slice 3) its weight
  // (g: an item's row's, flesh's from its voxels), the item's `material`
  // (its main part's: a shield's face) and whether it is a `shield`, the
  // body `part` a piece mostly is.
  function drop(d) {
    return {
      what: str(d.what) || DROPPED[d.pieceKind] || null,
      item: str(d.item),
      weight: num(d.weight),
      material: mat(d.material),
      shield: !!d.shield,
      part: str(d.part),
      surface: str(d.surface),
      // (the sound pass, slice 4) a body or a part come down on a body
      on: ONTO.includes(d.on) ? d.on : null,
    };
  }
  // A weapon taken, put down, stowed or drawn; (slice 3) the item, its
  // main part's `material`, whether it is a `shield`, its `weight` (g).
  // (the sound pass, slice 3) and the `place` it goes to (a stow, a put)
  // or comes from (a draw, a take): hip (a scabbard or the belt), back (a
  // strap over the shoulder), pouch, pack, rack, floor; null not known.
  const PLACES = ["hip", "back", "pouch", "pack", "rack", "floor"];
  function swap(d) {
    const action = ["take", "put", "stow", "draw"].includes(d.action) ? d.action : null;
    return { action, item: str(d.item), material: mat(d.material), shield: !!d.shield, weight: num(d.weight), place: PLACES.includes(d.place) ? d.place : null };
  }
  // A body heard breathing: today only a gasp is heard (Wind.heard).
  // (the sound pass, slice 4) and whose: its creature and sex (speakerOf)
  function breath(d) {
    return { effort: str(d.effort) || "gasp", creature: SPEAKERS.includes(d.creature) ? d.creature : null, sex: SEXES.includes(d.sex) ? d.sex : null };
  }

  // ---- the extra layers (sound only: never noises) ----
  // A drop of blood landing after a deep cut: its `size` 0..1 (louder,
  // lower for the first of a run, a deeper cut), the `surface` it landed
  // on (floor | wall; null not said).
  const SURFACES = ["floor", "wall"];
  // (the sound pass, slice 4) and what drips: blood, an undead's `ooze`
  // (thick, slow), an automaton's `oil` (thick, dark)
  const FLUIDS = ["blood", "ooze", "oil"];
  const POOLS = ["blood", "ooze", "vomit", "oil"]; // (weather, slice 7) the grid's liquids
  function drip(d) {
    const f = { size: unit(d.size) ?? 0.5, surface: SURFACES.includes(d.surface) ? d.surface : null };
    if (FLUIDS.includes(d.fluid) && d.fluid !== "blood") f.fluid = d.fluid; // (blood: as before, unsaid)
    if (d.pool) f.pool = true; // (weather, slice 7) it fell into a pool on the floor (a plip, not a tick)
    return f;
  }
  // A lodged blade pulled from the body: how `depth` 0..1 it was in, the
  // blade's `material`, whether it grated on `bone`.
  function withdraw(d) {
    return { depth: unit(d.depth) ?? 0.5, material: mat(d.material), bone: !!d.bone };
  }
  // Cloth and body moving fast between blows: `strength` 0..1, its `cause`
  // (dash | turn | posture | recover; null not said).
  const RUSTLES = ["dash", "turn", "posture", "recover"];
  function rustle(d) {
    return { strength: unit(d.strength) ?? 0.5, cause: RUSTLES.includes(d.cause) ? d.cause : null };
  }
  // A held weapon's tip dragged on stone: the tip's `material`, its
  // `speed` (m/s), the `surface` (floor | wall), the weapon's `weight` (g).
  function scrape(d) {
    return { material: mat(d.material), speed: num(d.speed) ?? 1, surface: SURFACES.includes(d.surface) ? d.surface : null, weight: num(d.weight) };
  }
  // The listener's own heartbeat: its `strain` 0..1 (strainOf), `bpm`.
  function heartbeat(d) {
    return { strain: unit(d.strain) ?? 0.5, bpm: num(d.bpm) ?? 80 };
  }

  // (firearms, slice 1) A gun fired: the gun's `weapon`, its round's
  // muzzle `speed` (m/s); `empty` a dry click (no round loaded). A noise
  // (Noise.KINDS.shot): heard far.
  function shot(d) {
    // (the sound pass, slice 2) and its row's own facts: the round's
    // `energy` at the muzzle (J: its weight and speed), the gun's `barrel`
    // (mm, its row's length), `long` (a two-handed gun), `auto` (fires on)
    // (modern guns: an energy gun's `zap`, "bolt" or "beam", and a `charged` bolt)
    return { weapon: str(d.weapon), speed: num(d.speed) ?? 350, empty: !!d.empty, energy: num(d.energy), barrel: num(d.barrel), long: !!d.long, auto: !!d.auto, zap: ZAPS.includes(d.zap) ? d.zap : null, charged: !!d.charged };
  }

  // ---- (the sound pass, slice 2) ranged ----
  const MISSILES = ["arrow", "bolt", "round", "thrown"];
  const ARMOURS = ["plate", "mail", "cloth"];
  const BOW_KINDS = ["bow", "longbow", "crossbow"];
  const BOW_STAGES = ["nock", "loose", "latch", "letdown"];
  const FLIGHTS = ["point", "tumble", "flat"];
  const FEEDS = ["magazine", "cylinder", "rifle", "tube", "cell"];
  const ZAPS = ["bolt", "beam"];
  // What sort of bow row `row` (its `bows` row) named `weapon` is: a
  // crossbow spans (span_ms), the longbow by its name, else a bow.
  const bowKindOf = (weapon, row) => (row && Number(row.span_ms) > 0 ? "crossbow" : weapon === "longbow" ? "longbow" : "bow");
  // How a gun row (`row`, its `guns` row) is loaded: shell by shell into a
  // pump gun's tube (round_ms, several pellets a shell), round by round
  // into a cylinder (round_ms), a two-handed gun's magazine and bolt, a
  // magazine.
  // (modern guns: a battery gun's cell is swapped: "cell")
  const feedOf = (row, hands) => (row && row.battery ? "cell" : row && Number(row.round_ms) > 0 ? (Number(row.pellets) > 1 ? "tube" : "cylinder") : Number(hands) >= 2 ? "rifle" : "magazine");
  // A bow's moment: `stage` nock | loose | latch (a crossbow spanned) |
  // letdown; the bow (`weapon`, `bow` its kind: bow | longbow | crossbow),
  // its draw `weight` (its draw_pm ÷ 1000: 1 a plain bow), the `share` of
  // a full draw it was loosed at.
  function bow(d) {
    return { stage: BOW_STAGES.includes(d.stage) ? d.stage : null, weapon: str(d.weapon), bow: BOW_KINDS.includes(d.bow) ? d.bow : null, weight: num(d.weight) ?? 1, share: unit(d.share) ?? 1 };
  }
  // (held) A draw under way: as a bow's, its `share` now, `full` (held at
  // its most: the hands shake), `spanning` (a crossbow's lever: its share
  // the span's).
  function draw(d) {
    return { ...bow(d), stage: null, share: unit(d.share) ?? 0, full: !!d.full, spanning: !!d.spanning };
  }
  // A throw: `stage` windup | release, the thing (`weapon`, its `weight`
  // g, the `shape` it flies in), the `share` of a full wind-up, the
  // `speed` it leaves at (m/s).
  function throwing(d) {
    return { stage: d.stage === "windup" ? "windup" : "release", weapon: str(d.weapon), weight: num(d.weight), shape: FLIGHTS.includes(d.shape) ? d.shape : null, share: unit(d.share) ?? 1, speed: num(d.speed) };
  }
  // (held) A wind-up under way: its `share`, the thing's `weight` (g).
  function windup(d) {
    return { share: unit(d.share) ?? 0, weight: num(d.weight) };
  }
  // (held) A thrown thing in flight: its `shape`, `spin` (rad/s), `speed`
  // (m/s), `weight` (g).
  function fly(d) {
    return { weapon: str(d.weapon), shape: FLIGHTS.includes(d.shape) ? d.shape : null, spin: num(d.spin) ?? 0, speed: num(d.speed) ?? 0, weight: num(d.weight) };
  }
  // A missile passing near the listener (or a body that hears it): its
  // `speed` (m/s), whether it is a `round`, how `near` it came (m).
  function whiz(d) {
    return { speed: num(d.speed) ?? 50, round: !!d.round, near: num(d.near) ?? 1 };
  }
  // A missile meeting something that is not a body: what it is (`what`
  // arrow | bolt | round | thrown; the thing's `weapon`), its `material`
  // where it met (the place's matter, or the held thing's), a `shield`
  // met, its `speed` (m/s) and `weight` (g), whether it `stuck` (in timber
  // or earth), `glance` (it skidded off), `water` (into water); a thrown
  // thing's `own` material (its main part's: what it clatters as).
  function missile(d) {
    return {
      what: MISSILES.includes(d.what) ? d.what : null, weapon: str(d.weapon), material: mat(d.material), own: mat(d.own), shield: !!d.shield,
      speed: num(d.speed), weight: num(d.weight), stuck: !!d.stuck, glance: !!d.glance, water: !!d.water,
    };
  }
  // A gun's reload: `stage` start | done | stop (let go early), how it is
  // fed (`feed` magazine | cylinder | rifle | tube: feedOf), the gun's `weapon`,
  // the `rounds` going in.
  function reload(d) {
    return { stage: ["start", "done", "stop"].includes(d.stage) ? d.stage : null, feed: FEEDS.includes(d.feed) ? d.feed : null, weapon: str(d.weapon), rounds: num(d.rounds) };
  }
  // (held) A revolver's rounds going in one at a time, every `roundMs`.
  function loading(d) {
    return { feed: FEEDS.includes(d.feed) ? d.feed : null, roundMs: num(d.roundMs) ?? 500, rounds: num(d.rounds) };
  }
  // An arrow pulled out of a body: `stage` start | done | stop, how `depth`
  // (0..1) it was in, whether its head is against `bone`.
  function pull(d) {
    return { stage: ["start", "done", "stop"].includes(d.stage) ? d.stage : null, depth: unit(d.depth) ?? 0.5, bone: !!d.bone };
  }
  // (held) A pull under way: its `depth`, `bone`, and how far it is (`share`).
  function pulling(d) {
    return { depth: unit(d.depth) ?? 0.5, bone: !!d.bone, share: unit(d.share) ?? 0 };
  }

  // ---- (the sound pass, slice 3) melee and weapons ----
  // A weapon met a wall or the floor: the place's `material` (its matter),
  // the weapon (`weapon`, its `own` striking part's material, `weight` g),
  // its `speed` into the surface (m/s), `slide` (it went on along it: a
  // scrape after the knock), `stuck` (a point or an edge stayed in it),
  // the `surface` (floor | wall), `blunt` (a blunt head met it).
  function impact(d) {
    return { weapon: str(d.weapon), material: mat(d.material), own: mat(d.own), weight: num(d.weight), speed: num(d.speed) ?? 2, slide: !!d.slide, stuck: !!d.stuck, surface: SURFACES.includes(d.surface) ? d.surface : null, blunt: !!d.blunt };
  }
  // An armour piece knocked loose: its straps torn and it clattering
  // down; the `armour` it is (plate | mail | cloth), `heavy` plate, its
  // `weight` (g), its `piece` (the body part it covered).
  function shed(d) {
    return { armour: ARMOURS.includes(d.armour) ? d.armour : null, heavy: !!d.heavy, weight: num(d.weight), piece: str(d.piece) };
  }
  // A body shoved back by a blow on its guard or a parry: how far
  // (`distance`, m), `parried` (thrown back by a parry: harder).
  function shove(d) {
    return { distance: num(d.distance) ?? 0.2, parried: !!d.parried };
  }
  // A flail's chain wrapping something (`stage` wrap): the head's `speed`
  // (m/s), its `weight` (g), the `material` of what it wrapped, a `shield`'s rim.
  function chain(d) {
    return { stage: d.stage === "wrap" ? "wrap" : null, speed: num(d.speed) ?? 3, weight: num(d.weight), material: mat(d.material), shield: !!d.shield };
  }
  // A weapon damaged: `stage` snap (a piece broke off) | chip (a bite out
  // of its edge) | bone (bone marked its edge) | stone (the place scuffed
  // it); its `material`, `lost` voxels, `marked` voxels newly marked, its
  // `weight` (g).
  const DAMAGES = ["snap", "chip", "bone", "stone"];
  function damage(d) {
    return { stage: DAMAGES.includes(d.stage) ? d.stage : null, weapon: str(d.weapon), material: mat(d.material), lost: num(d.lost) ?? 0, marked: num(d.marked) ?? 0, weight: num(d.weight) };
  }
  // A hammer blow on the anvil beating a weapon's dents out: the weapon's
  // `material` and `weight` (g), `last` (the last blow: it is done).
  function anvil(d) {
    return { weapon: str(d.weapon), material: mat(d.material), weight: num(d.weight), last: !!d.last };
  }
  // (held) A flail carried or spun: its head's `speed` (m/s), its chain's
  // own `links` motion (m/s: how fast the links move about the hand), `spin`
  // (spun round: its whirr), the spin's `share` of the fastest the arm can
  // whirl it, its head's `weight` (g).
  function flail(d) {
    return { speed: num(d.speed) ?? 0, links: num(d.links) ?? 0, spin: !!d.spin, share: unit(d.share) ?? 0, weight: num(d.weight) };
  }
  // (held) An edge drawn along the whetstone: its `material`, its `length`
  // (mm), how far it is honed (`share`).
  function hone(d) {
    return { weapon: str(d.weapon), material: mat(d.material), length: num(d.length), share: unit(d.share) ?? 0 };
  }

  // ---- (the sound pass, slice 4) bodies ----
  // A body meeting the floor or a body, not as it went down (that is
  // `fall`): a ragdoll's later contacts (a bounce, a roll), or a fall from a
  // height onto the feet. `speed` (m/s) it met at; `drop` (m) it fell
  // (a fall from a height); `feet` it came down on its feet; `on` floor |
  // body | water; `armour` it wears; its `creature`.
  function land(d) {
    return { speed: num(d.speed), drop: num(d.drop), feet: !!d.feet, on: ONTO.includes(d.on) ? d.on : "floor",
      armour: ARMOURS.includes(d.armour) ? d.armour : null, creature: SPEAKERS.includes(d.creature) ? d.creature : null };
  }
  // A body crushed under falling matter: the piece's `blocks` (how many
  // came down), its `drop` (m), its `material` (the place's name).
  function crush(d) {
    return { blocks: num(d.blocks) ?? 1, drop: num(d.drop), material: mat(d.material), creature: SPEAKERS.includes(d.creature) ? d.creature : null };
  }
  // Bone breaking by its own crack, not a blow's: `bone` ribs | skull |
  // limb, `level` the break's (1 cracked, 2 broken through), the creature.
  const BREAKS = ["ribs", "skull", "limb"];
  function crack(d) {
    return { bone: BREAKS.includes(d.bone) ? d.bone : "limb", level: num(d.level) ?? 1, creature: SPEAKERS.includes(d.creature) ? d.creature : null };
  }
  // A body moving on the ground: `action` down (lying down at will) | roll
  // | crawl (one pull) | rise; the armour it wears, its `load` (kg), its
  // creature: heard as cloth, armour and the floor.
  const MOVES = ["down", "roll", "crawl", "rise"];
  function move(d) {
    return { action: MOVES.includes(d.action) ? d.action : "down", armour: ARMOURS.includes(d.armour) ? d.armour : null, load: num(d.load) ?? 0,
      creature: SPEAKERS.includes(d.creature) ? d.creature : null };
  }
  // (held) A wound being bandaged: how far (`share` 0..1).
  function wrap(d) {
    return { share: unit(d.share) ?? 0 };
  }
  // (held) A skeleton's or an automaton's frame while it lives: its
  // `creature`, its `speed` (m/s, horizontal), how far its works have
  // `jam`med (0..1: an automaton running out of oil, Creature.slowOf), and
  // whether it is `down`.
  function frame(d) {
    return { creature: SPEAKERS.includes(d.creature) ? d.creature : null, speed: num(d.speed) ?? 0, jam: unit(d.jam) ?? 0, down: !!d.down };
  }

  // ---- (the sound pass, slice 5) the place ----
  // Something going into water: its `mass` (kg), its `speed` (m/s, down
  // through the surface), `what` it is (body | piece | item | matter).
  const SPLASHED = ["body", "piece", "item", "matter"];
  function splash(d) {
    return { mass: num(d.mass) ?? 5, speed: num(d.speed) ?? 2, what: SPLASHED.includes(d.what) ? d.what : null };
  }
  // (held) A body in water: `mode` wade (the water about its legs) | swim
  // (afloat, its strokes) | under (its head under) | drown (under, out of
  // wind: it breathes water); the `depth` over its feet (m), its `speed`
  // (m/s), its creature.
  const SWIM_MODES = ["wade", "swim", "under", "drown"];
  function swim(d) {
    return { mode: SWIM_MODES.includes(d.mode) ? d.mode : "wade", depth: num(d.depth) ?? 0, speed: num(d.speed) ?? 0, creature: SPEAKERS.includes(d.creature) ? d.creature : null };
  }
  // A foot slipping on ice: the body's `speed` (m/s), its armour and load.
  function slip(d) {
    return { speed: num(d.speed) ?? 2, armour: ARMOURS.includes(d.armour) ? d.armour : null, load: num(d.load) ?? 0 };
  }
  // (held) Feet skidding on ice: the body's `speed` (m/s) and how hard
  // its feet fight the slide (`scrabble` 0..1: its speed changing).
  function skid(d) {
    return { speed: num(d.speed) ?? 0, scrabble: unit(d.scrabble) ?? 0 };
  }
  // Fire: `stage` catch (a block or a body catching; with oil a flare) |
  // light (a torch or an arrow lit, a blade come out hot: `what` torch |
  // arrow | hot) | out (a fire dying) | hiss (water on it) | spill (oil
  // spilt); its `size` (m²: the tops burning), the `oil` (ml) on it.
  const FIRE_STAGES = ["catch", "light", "out", "hiss", "spill"];
  function fire(d) {
    return { stage: FIRE_STAGES.includes(d.stage) ? d.stage : null, size: num(d.size) ?? 0.3, oil: num(d.oil) ?? 0, what: str(d.what), body: !!d.body };
  }
  // (held) A fire burning: its `size` (m²), `heat` (its fuel's: the
  // server's), the `oil` (ml) burning on it; a `body` aflame (`parts` of
  // it burning).
  function blaze(d) {
    return { size: num(d.size) ?? 0.3, heat: num(d.heat) ?? 0, oil: num(d.oil) ?? 0, body: !!d.body, parts: num(d.parts) ?? 0 };
  }
  // (held) A small flame: `mode` torch (a lit thing, carried or set down)
  // | hot (a heated blade) | kindle (a thing held in a fire, catching or
  // heating); its `speed` (m/s, how fast it is swung).
  const FLAMES = ["torch", "hot", "kindle"];
  function flame(d) {
    return { mode: FLAMES.includes(d.mode) ? d.mode : "torch", speed: num(d.speed) ?? 0 };
  }
  // A mechanism (Mech's) and how it moves: its `motion` turn | slide |
  // hinge | swing, its `material` (most of its blocks'), its `mass` (kg), its
  // `speed` (m/s: at its rim or along its slide; a swing's signed, its
  // way), what it hangs by (`hung` rope | chain), `fall` (let fall: a
  // dropped portcullis or weight), turned by the `water` (the mill's
  // wheel) or `driven` by another, its `size` (m: its reach from its
  // pivot). One-shot (`mech`): `stage` start | stop.
  const MECHS = ["turn", "slide", "hinge", "swing"];
  function works(d) {
    return { motion: MECHS.includes(d.motion) ? d.motion : null, material: mat(d.material), mass: num(d.mass) ?? 100, speed: num(d.speed) ?? 0,
      hung: d.hung === "rope" || d.hung === "chain" ? d.hung : null, fall: !!d.fall, water: !!d.water, driven: !!d.driven, size: num(d.size) ?? 1 };
  }
  function mech(d) {
    return { ...works(d), stage: d.stage === "start" || d.stage === "stop" ? d.stage : null };
  }
  // A block of the place cracked or broken: its `material`, how many
  // `blocks` went at once, the `level` it is at (1..3 cracked further, 4
  // gone), `burnt` (it burnt through).
  function breaking(d) {
    return { material: mat(d.material), blocks: num(d.blocks) ?? 1, level: num(d.level) ?? 1, burnt: !!d.burnt };
  }
  // Fallen matter landing: its `material`, `mass` (kg), `blocks`, the
  // `drop` (m) it fell, into `water`.
  function rubble(d) {
    return { material: mat(d.material), mass: num(d.mass) ?? 100, blocks: num(d.blocks) ?? 1, drop: num(d.drop) ?? 1, water: !!d.water };
  }
  // (held) A large piece of the place falling: its `mass` (kg), its
  // `speed` (m/s) now, its `material`.
  function rush(d) {
    return { mass: num(d.mass) ?? 100, speed: num(d.speed) ?? 0, material: mat(d.material) };
  }

  // ---- (the sound pass, slice 6) the ladder, handling, the sweep ----
  // The bell: `stage` ring (struck: the next bout called) | start (the
  // opponent's gate shut behind it: two quick strokes) | reprieve (a win:
  // one soft stroke as your gate rises).
  const BELLS = ["ring", "start", "reprieve"];
  function bell(d) {
    return { stage: BELLS.includes(d.stage) ? d.stage : "ring" };
  }
  // The terminal, a stone in the world: `stage` open (E at it) | bank
  // (points banked: `points` of them) | spend (points spent) | reform (a
  // body re-forming, at the body: its `points` spent, 0 a win's regrowth).
  const TERMINALS = ["open", "bank", "spend", "reform"];
  function terminal(d) {
    return { stage: TERMINALS.includes(d.stage) ? d.stage : "open", points: num(d.points) ?? 1, creature: SPEAKERS.includes(d.creature) ? d.creature : null };
  }
  // Gear handled: `stage` guard-up | guard-down (a guard raised, lowered:
  // its `item`'s `material`, `shield`, `weight` g) | pack-on | pack-off |
  // quiver-on | quiver-off | fetch (an arrow taken up off the floor) | don
  // (a piece put on at once: the stand) | refill (a stand given a piece) |
  // aim (raised to the eye); the `suit` (cloth | mail | plate) of a piece.
  const GEARS = ["guard-up", "guard-down", "pack-on", "pack-off", "quiver-on", "quiver-off", "fetch", "don", "refill", "aim"];
  const SUITS = ["cloth", "mail", "plate"];
  function gear(d) {
    return { stage: GEARS.includes(d.stage) ? d.stage : null, material: mat(d.material), shield: !!d.shield, weight: num(d.weight), suit: SUITS.includes(d.suit) ? d.suit : null, armour: ARMOURS.includes(d.armour) ? d.armour : null };
  }
  // A weapon stuck in the place wrenched free: the block's `matter`, the
  // weapon's `material` and `weight` (g).
  function wrench(d) {
    return { matter: mat(d.matter), material: mat(d.material), weight: num(d.weight) };
  }
  // A jump's take-off: its `speed` (m/s up), the body's armour and `load` (kg).
  function jump(d) {
    return { speed: num(d.speed) ?? 3, armour: ARMOURS.includes(d.armour) ? d.armour : null, load: num(d.load) ?? 0, creature: SPEAKERS.includes(d.creature) ? d.creature : null };
  }
  // Crouching (`up` false) or rising from it: the body's armour and load.
  function crouch(d) {
    return { up: !!d.up, armour: ARMOURS.includes(d.armour) ? d.armour : null, load: num(d.load) ?? 0, creature: SPEAKERS.includes(d.creature) ? d.creature : null };
  }
  // A body retching: its `creature` and `sex` (its throat), and whether
  // it brings anything up (`spill`).
  const whose = (d) => (d.speaker === "player" || d.speaker === "clone" ? d.speaker : null);
  function retch(d) {
    return { speaker: whose(d), creature: SPEAKERS.includes(d.creature) ? d.creature : null, sex: SEXES.includes(d.sex) ? d.sex : null, spill: d.spill !== false };
  }
  // (held) A swing held charging: its `share` (0..1), the weapon's
  // `weight` (g) and `material`, the body's creature and sex.
  function charge(d) {
    return { speaker: whose(d), share: unit(d.share) ?? 0, weight: num(d.weight), material: mat(d.material), creature: SPEAKERS.includes(d.creature) ? d.creature : null, sex: SEXES.includes(d.sex) ? d.sex : null };
  }
  // (held) Handling: `mode` strap (armour put on or taken off: its
  // `suit`, `off`) | buckle (a pack put on or off) | rummage (a reach into
  // a pack); its `share` (0..1) of its time.
  const HANDLES = ["strap", "buckle", "rummage"];
  function handle(d) {
    return { mode: HANDLES.includes(d.mode) ? d.mode : "strap", share: unit(d.share) ?? 0, suit: SUITS.includes(d.suit) ? d.suit : null, off: !!d.off };
  }
  // (held) A plate pried off an automaton: its `share` (0..1).
  function pry(d) {
    return { share: unit(d.share) ?? 0 };
  }
  // (held) A lung that does not fill: the body's creature and sex.
  function wheeze(d) {
    return { speaker: whose(d), creature: SPEAKERS.includes(d.creature) ? d.creature : null, sex: SEXES.includes(d.sex) ? d.sex : null };
  }

  const FACTS = { step, swing, blow, clash, fall, drop, swap, breath, voice, drip, withdraw, rustle, scrape, heartbeat, shot,
    bow, draw, throw: throwing, windup, fly, whiz, missile, reload, loading, pull, pulling,
    impact, shed, shove, chain, damage, anvil, flail, hone,
    land, crush, crack, move, wrap, frame,
    splash, swim, slip, skid, fire, blaze, flame, mech, works, break: breaking, rubble, rush,
    bell, terminal, gear, wrench, jump, crouch, retch, charge, handle, pry, wheeze };

  // ---- a blow's facts, from what reached the browser ----
  // The server's tissue index (game/src/schema.rs Tissue: 0 Skin, 1 Fat,
  // 2 Muscle, 3 Bone, 4 Nerve, 5 Brain, 6 Heart, 7 Lung, 8 Gut, 9 Armor,
  // 10/11 the eyes, 12 Artery) to the tally's groups. An artery is a
  // relabelled muscle cell and sounds as one.
  const GROUP = ["skin", "fat", "muscle", "bone", "nerve", "organ", "organ", "organ", "organ", "armor", "organ", "organ", "muscle", "organ", "organ", "organ", "organ", "muscle", "nerve"]; // (17 tendon, 18 feeling nerve; 13..16 the gut's organs, slice 4)
  const BONE = 3, CRUSHED = 1; // (a voxel's state 1: crushed, as voxels.js)
  const cell = (c) => `${c.part}:${c.x}:${c.y}:${c.z}`;

  // A strike's running tally, from empty: the voxels it cut (cell →
  // { part, tissue }), the ones it crushed, and the voxels of the pieces
  // it cut loose (which left whole: never counted as cut).
  const tally = () => ({ cut: new Map(), crushed: [], pieceVoxels: 0, pieceParts: new Map() });
  // One voxel change of the struck body into `t`: `before` the voxel as
  // the body had it before the change ({ part, tissue, state }), or null.
  // A removal of a voxel it had is cut; a voxel it had now crushed (and
  // not before) is crushed; anything else (a bruise, a voxel put anew) is
  // not this tally's.
  function noteChange(t, before, c) {
    if (!c || !before) return;
    if (c.removed) t.cut.set(cell(c), { part: c.part, tissue: before.tissue });
    else if (c.state === CRUSHED && before.state !== CRUSHED) t.crushed.push({ part: c.part, tissue: before.tissue });
  }
  // One voxel change of a piece the strike cut loose: a voxel put into the
  // piece left the body whole, not cut (the server keeps its part and
  // cell: game/src/strike.rs Freed::commit).
  function notePiece(t, c) {
    if (!c || c.removed) return;
    t.cut.delete(cell(c));
    t.pieceVoxels++;
    t.pieceParts.set(c.part, (t.pieceParts.get(c.part) || 0) + 1);
  }
  // What the strike in `t` did, by tissue: { skin, fat, muscle, bone,
  // nerve, organ, armor (cut), crushed, crushedBone, removed (all cut) },
  // and the part it struck most (cut and crushed; the lowest of equals) and
  // the main part of what came off (null: none).
  function tissueOf(t) {
    const out = { skin: 0, fat: 0, muscle: 0, bone: 0, nerve: 0, organ: 0, armor: 0, crushed: 0, crushedBone: 0, removed: 0 };
    const per = new Map();
    const hit = (p) => per.set(p, (per.get(p) || 0) + 1);
    for (const v of t.cut.values()) {
      const g = GROUP[v.tissue];
      if (g) out[g]++;
      out.removed++;
      hit(v.part);
    }
    for (const v of t.crushed) {
      out.crushed++;
      if (v.tissue === BONE) out.crushedBone++;
      hit(v.part);
    }
    return { tissue: out, part: most(per), piecePart: most(t.pieceParts) };
  }
  function most(map) {
    let best = null, n = 0;
    for (const [p, k] of map) if (k > n || (k === n && p < best)) [best, n] = [p, k];
    return best;
  }

  // A part's census in a body's voxels (an iterable of { part, x, y, z,
  // tissue, state }, or a voxel set's Map of them), for each part in
  // `parts` (an iterable of part indices): { all, bone, crushed,
  // layers (y → [all, bone]: its cross-sections along the limb), boneOpen
  // (a bone voxel with no voxel of its part beside it, across the limb: x
  // or z; along it, y, a joint's neighbour is another part's) }.
  function census(voxels, parts) {
    const out = new Map(), cells = new Map();
    for (const p of parts) {
      out.set(p, { all: 0, bone: 0, crushed: 0, layers: new Map(), boneOpen: false });
      cells.set(p, new Set());
    }
    const mine = [];
    for (const v of voxels instanceof Map ? voxels.values() : voxels) {
      const c = out.get(v.part);
      if (!c) continue;
      mine.push(v);
      const bone = v.tissue === BONE ? 1 : 0;
      c.all++;
      c.bone += bone;
      if (v.state === CRUSHED) c.crushed++;
      const l = c.layers.get(v.y) || [0, 0];
      l[0]++;
      l[1] += bone;
      c.layers.set(v.y, l);
      cells.get(v.part).add(`${v.x}:${v.y}:${v.z}`);
    }
    for (const v of mine) {
      const c = out.get(v.part);
      if (c.boneOpen || v.tissue !== BONE) continue;
      const has = cells.get(v.part);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!has.has(`${v.x + dx}:${v.y}:${v.z + dz}`)) {
          c.boneOpen = true;
          break;
        }
      }
    }
    return out;
  }
  // The most of a part ever seen (`prev`, or null: none yet) with census
  // `c`: its whole count, its bone, each cross-section's.
  function peakOf(prev, c) {
    const layers = new Map(prev ? prev.layers : []);
    for (const [y, [a, b]] of c.layers) {
      const p = layers.get(y) || [0, 0];
      layers.set(y, [Math.max(p[0], a), Math.max(p[1], b)]);
    }
    for (const [y, p] of layers) if (!c.layers.has(y)) layers.set(y, p); // (a whole cross-section gone: kept)
    return { all: Math.max(prev ? prev.all : 0, c.all), bone: Math.max(prev ? prev.bone : 0, c.bone), layers };
  }
  // The state of a part (census `c`) against the most of it seen (`peak`):
  // `worst` the share gone from its most-cut cross-section (0..1),
  // `boneCut` (a cross-section with less bone than it had), `boneOpen`
  // (census), `crushedShare`, and `state`:
  //   nearly  - worst ≥ NEARLY, or bone cut and worst ≥ NEARLY_BONE;
  //   bone    - bone cut or laid open;
  //   opened  - worst ≥ OPENED, or crushed ≥ OPENED of it;
  //   intact  - otherwise.
  const OPENED = 0.08, NEARLY = 0.6, NEARLY_BONE = 0.4;
  function partState(c, peak) {
    let worst = 0, boneCut = false;
    if (c && peak) {
      for (const [y, [a, b]] of peak.layers) {
        const now = c.layers.get(y) || [0, 0];
        if (a > 0) worst = Math.max(worst, 1 - now[0] / a);
        if (now[1] < b) boneCut = true;
      }
    }
    const boneOpen = !!(c && c.boneOpen), crushedShare = c && c.all ? c.crushed / c.all : 0;
    const state = worst >= NEARLY || (boneCut && worst >= NEARLY_BONE) ? "nearly"
      : boneCut || boneOpen ? "bone"
        : worst >= OPENED || crushedShare >= OPENED ? "opened" : "intact";
    return { state, worst, boneCut, boneOpen, crushedShare };
  }
  // A `struck` reply's momentum: at the start, what was left (none when
  // it stopped in a body: `stopped_pm` ≥ 0), whether it stopped.
  function momentumOf(msg) {
    const momentum = num(msg && msg.momentum);
    const stopped = !!msg && Number.isFinite(msg.stoppedPm) && msg.stoppedPm >= 0;
    const left = momentum === null ? null : stopped ? 0 : Math.max(0, momentum - Math.max(0, num(msg.absorbed) || 0));
    return { momentum, left, stopped };
  }

  // ---- a body's voice, from what happened to it ----
  // The cry of the body a blow (`desc`, a blow's description) struck:
  // { gesture hit | severed, intensity 0..1 } by how much it took (cut,
  // weighted by tissue; crushed counts half: a crushing blow hurts), or
  // null when it took nothing (a blow that cut and crushed nothing is not
  // cried at).
  function cryOf(desc) {
    const t = desc && desc.tissue;
    const severed = !!desc && (!!desc.severed || desc.pieceVoxels > 0);
    if (!t) return severed ? { gesture: "severed", intensity: 0.8 } : null;
    const amount = (t.skin || 0) * 0.4 + (t.fat || 0) * 0.6 + (t.muscle || 0) + (t.nerve || 0) * 2.5 + (t.organ || 0) * 2.5
      + (t.bone || 0) * 1.5 + (t.crushed || 0) * 0.5 + (t.crushedBone || 0) * 1;
    if (!(amount > 0) && !severed) return null;
    const intensity = Math.min(1, Math.pow(amount / 120, 0.6));
    if (severed) return { gesture: "severed", intensity: Math.min(1, Math.max(0.6, intensity, 0.5 + (desc.pieceShare || 0) * 3)) };
    return { gesture: "hit", intensity: Math.max(0.1, intensity) };
  }
  // The effort of a swing let go (a swing's facts: heavy, charge) by a
  // body whose wind is `wind` (0..`capacity`, a Wind record's) and
  // `strength` (Wind.strength, 0..1; 0 gasping): { gesture effort,
  // intensity, breathy, light (a light swing neither held nor charged) }.
  const CHARGED = 0.1; // (a charge above this is a charged swing's, for the effort)
  function effortOf(f, wind, capacity, strength) {
    const charge = (f && unit(f.charge)) || 0;
    const intensity = Math.min(1, 0.25 + (f && f.heavy ? 0.35 : 0) + 0.4 * charge);
    const full = Number.isFinite(capacity) && capacity > 0 ? capacity : 1000;
    const low = Number.isFinite(wind) ? 1 - Math.max(0, Math.min(1, wind / full)) : 0;
    const tired = Number.isFinite(strength) ? 1 - Math.max(0, Math.min(1, strength)) : 0;
    const light = !(f && (f.heavy || f.held)) && charge <= CHARGED;
    return { gesture: "effort", intensity, breathy: Math.min(1, 0.15 + 0.45 * low + 0.6 * tired), light };
  }
  // ---- slice 3: what met what ----
  // A weapon row (the `arms` frame's: `parts` with name, from_mm, to_mm,
  // material; `zones` with from_mm, to_mm, contact, pointed; a shield's
  // `plate` with its `face`) read for the part of it that sounds.
  const partsOf = (row) => (row && Array.isArray(row.parts) ? row.parts.filter((p) => p && Number.isFinite(p.from_mm) && Number.isFinite(p.to_mm)) : []);
  const zonesOf = (row) => (row && Array.isArray(row.zones) ? row.zones.filter((z) => z && Number.isFinite(z.from_mm) && Number.isFinite(z.to_mm)) : []);
  const lengthOf = (row) => Math.max(0, ...zonesOf(row).map((z) => z.to_mm));
  const facts = (p) => ({ part: str(p.name), material: mat(p.material), length: p.to_mm - p.from_mm, shield: false });
  // The part of `row` at `mm` from its base: of those covering it, the
  // shortest (a head over the end of its haft); null when none does.
  function partAt(row, mm) {
    let best = null;
    for (const p of partsOf(row)) if (p.from_mm <= mm && mm <= p.to_mm && (!best || p.to_mm - p.from_mm < best.to_mm - best.from_mm)) best = p;
    return best ? facts(best) : null;
  }
  // A shield's face: its plate's material (wood for the round shield and
  // the buckler, iron for the kite), its extent along.
  const faceOf = (row) => ({ part: "face", material: mat(row.plate.face) || mat((partsOf(row)[0] || {}).material), length: lengthOf(row) || null, shield: true });
  // The part of `row` that strikes with contact `contact` (edge | point |
  // blunt; null: any): the middle of the tip-most zone of that contact (a
  // spear's blunt zone is its wooden shaft, its point its steel head; a
  // mace's blunt tip its iron head; a sword's edge its blade), or of the
  // tip-most zone when none matches. A shield strikes with its face.
  // { part, material, length (mm), shield }, or null (no parts: the bare
  // fist, or an older server's row).
  const ZONE_OF = { edge: (z) => z.contact === "edged", point: (z) => z.contact === "piercing" || !!z.pointed, blunt: (z) => z.contact === "blunt" };
  function strikingPart(row, contact = null) {
    if (!row) return null;
    if (row.plate && typeof row.plate === "object") return faceOf(row);
    const parts = partsOf(row);
    if (!parts.length) return null;
    const all = zonesOf(row), want = ZONE_OF[contact], some = want ? all.filter(want) : [];
    const zones = some.length ? some : all;
    if (!zones.length) return facts(parts.reduce((a, b) => (b.to_mm > a.to_mm ? b : a)));
    const z = zones.reduce((a, b) => (b.to_mm > a.to_mm ? b : a));
    return partAt(row, (z.from_mm + z.to_mm) / 2) || facts(parts.reduce((a, b) => (b.to_mm > a.to_mm ? b : a)));
  }
  // The part of `row` another weapon met `along` (0 base .. 1 tip, by its
  // zones' length: Bout.weaponTouch's) of it: a shield's face whatever
  // the place; a weapon's part there (a spear or a mace met on its wooden
  // shaft, a sword on its blade); its striking part when `along` is not
  // known.
  function metPart(row, along) {
    if (!row) return null;
    if (row.plate && typeof row.plate === "object") return faceOf(row);
    const len = lengthOf(row);
    if (Number.isFinite(along) && len > 0) {
      const p = partAt(row, Math.max(0, Math.min(1, along)) * len);
      if (p) return p;
    }
    return strikingPart(row);
  }
  // An item's facts for a sound: weapon `weapon` (its row name), the part
  // `part` (strikingPart's or metPart's), its weight `weight` (g).
  const itemFacts = (weapon, part, weight) => ({ weapon: str(weapon), material: part ? part.material : null, part: part ? part.part : null, length: part ? part.length : null, weight: num(weight), shield: !!(part && part.shield) });
  // A `clash` frame's facts for its sound (Net's: outcome T went through,
  // S stopped, B both; `leftPm` the momentum the attacker kept; `guard`
  // { openMs (knocked open from the meeting), taken (whole units) };
  // `parry`; `bite`): { outcome parried | guarded | met, beaten (a guard
  // knocked open, or gone through), through, kept 0..1, taken, bite }.
  function clashOf(msg) {
    const m = msg || {}, g = m.guard || null, outcome = m.parry ? "parried" : g ? "guarded" : "met";
    const taken = g && Number.isFinite(g.taken) ? g.taken : null;
    return {
      outcome, taken,
      beaten: outcome === "guarded" && ((Number(g.openMs) || 0) > 0 || m.outcome === "T"),
      through: m.outcome === "T",
      kept: Number.isFinite(m.leftPm) ? Math.max(0, Math.min(1, m.leftPm / 1000)) : null,
      bite: Number(m.bite) > 0,
    };
  }
  // The momentum at a clash's meeting (whole units): what the guard took
  // (`taken`, a parry's too), else the strike's own at its start (its
  // `struck` reply's, which follows the clash: `struckMomentum`); null
  // when neither is known.
  function clashMomentum(taken, struckMomentum) {
    if (Number.isFinite(taken) && taken > 0) return taken;
    return Number.isFinite(struckMomentum) && struckMomentum > 0 ? struckMomentum : null;
  }
  // What `n` voxels of flesh `voxelMm` across weigh, grams (a body is
  // about as dense as water).
  const FLESH_G_CM3 = 1.05;
  function fleshGrams(n, voxelMm) {
    if (!(n > 0) || !(voxelMm > 0)) return null;
    return Math.round(n * Math.pow(voxelMm / 10, 3) * FLESH_G_CM3);
  }

  // ---- slice 4: falls and deaths ----
  // How a body with capability bits `caps` (Mortal's: STAND_LEFT 2,
  // STAND_RIGHT 3, CONSCIOUS 4, ALIVE 5) is down: dead, unconscious (alive
  // but not), legless (awake, no leg stands), or null (not down).
  function fallCause(caps) {
    if (!Number.isInteger(caps)) return null;
    const has = (b) => ((caps >> b) & 1) === 1;
    if (!has(5)) return "dead";
    if (!has(4)) return "unconscious";
    if (!has(2) && !has(3)) return "legless";
    return null;
  }
  // The voice of a body's death, from its `death` row (Net's: `cause` head
  // | brain | heart; null: not come) and whether it was `aware` (awake) as
  // it died: { gesture death, style, intensity, cause }, or null for
  // silence. A head taken cuts a cry off (silence when it was not awake);
  // a brain killed is silent; a heart, or a death of a cause not known,
  // goes out as a failing breath with a rattle (fainter when not awake).
  // (the sound pass, slice 4) By cause, each as itself (`o`: { creature,
  // aflame }): bled out (`bled`) a long fading breath; drowned (suffocated,
  // `how` drowned) choked gasps and bubbles; smoke a cough to a choke; a
  // body aflame as it died (awake) a cry breaking into gasps. A skeleton or
  // an automaton has no voice: its end is its frame's (`collapse`: bones
  // falling, or works winding down), whatever the cause.
  function deathOf(row, aware = true, o = {}) {
    const cause = row && typeof row.cause === "string" ? row.cause : null;
    if (o && (o.creature === "skeleton" || o.creature === "automaton")) return { gesture: "death", style: "collapse", intensity: aware ? 0.7 : 0.5, cause };
    if (cause === "brain") return null;
    if (cause === "head") return aware ? { gesture: "death", style: "cut", intensity: 0.7, cause } : null;
    const k = aware ? 0.6 : 0.35;
    if (o && o.aflame && aware) return { gesture: "death", style: "burning", intensity: 0.8, cause };
    if (cause === "bled") return { gesture: "death", style: "bled", intensity: k, cause };
    if (cause === "suffocated" && row.how === "drowned") return { gesture: "death", style: "drowned", intensity: k, cause };
    if (cause === "suffocated" && row.how === "smoke") return { gesture: "death", style: "smoke", intensity: k, cause };
    return { gesture: "death", style: "rattle", intensity: k, cause };
  }

  // Whether body `body` may make a `gesture` sound at `t` (ms), given
  // `last` (a Map the caller keeps: body:channel → ms): cries (hit,
  // severed) share one channel, efforts another; at most one per channel
  // every `gap` ms, except that a severing's cry breaks through a hit's.
  const VOICE_GAP_MS = 250;
  function voiceDue(last, body, gesture, t, gap = VOICE_GAP_MS) {
    const ch = gesture === "effort" ? "effort" : "cry", k = `${body}:${ch}`, prev = last.get(k);
    if (prev && t - prev.t < gap && !(gesture === "severed" && prev.gesture !== "severed")) return false;
    last.set(k, { t, gesture });
    return true;
  }

  // ---- the extra layers: when they sound (pure; the caller keeps the state) ----
  // A plain rate limit: whether `key` may sound at `t` (ms) with at most
  // one per `gap` ms (`last`: a Map the caller keeps, key → ms).
  function due(last, key, t, gap) {
    const prev = last.get(key);
    if (Number.isFinite(prev) && t - prev < gap) return false;
    last.set(key, t);
    return true;
  }

  // 1. Blood. How deep a blow (its description) cut, for the drips after
  // it: 0 below DEEP_SOFT voxels of soft tissue cut and nothing severed;
  // up to 1 with more flesh, bone and a piece off (a stump bleeds most).
  const DEEP_SOFT = 12, DEEP_FULL = 60;
  function bleedDepth(desc) {
    const t = desc && desc.tissue;
    const soft = t ? (t.skin || 0) + (t.fat || 0) + (t.muscle || 0) + (t.nerve || 0) + (t.organ || 0) : 0;
    const severed = !!desc && (!!desc.severed || desc.pieceVoxels > 0);
    if (soft < DEEP_SOFT && !severed) return 0;
    const flesh = Math.min(1, (soft + 0.5 * ((t && t.bone) || 0)) / DEEP_FULL);
    return Math.min(1, severed ? Math.max(0.6, flesh) + 0.3 + 2 * (desc.pieceShare || 0) : flesh);
  }
  // A run of drops after a cut: open for BLEED_MS (+ BLEED_MORE_MS × depth)
  // from `t`; within it a tick is let through at most every gap, the gap
  // widening from DRIP_GAP_MS[0] to [1] as the run ages, each tick smaller
  // (a decaying patter). A deeper cut reopening an older run takes over.
  const BLEED_MS = 900, BLEED_MORE_MS = 1600, DRIP_GAP_MS = [45, 340];
  // (`fake`: no real drop has landed in DRIP_FALLBACK_MS, so the caller
  // ticks the run itself under the wound, `pos`)
  const bleed = () => ({ from: 0, until: 0, depth: 0, lastAt: -Infinity, heard: 0, pos: null, fake: false });
  function bleedOpen(b, depth, t, pos = null) {
    if (!(depth > 0)) return false;
    const left = b.until > t ? b.depth * (b.until - t) / (b.until - b.from) : 0;
    if (left > depth) return false;
    Object.assign(b, { from: t, until: t + BLEED_MS + BLEED_MORE_MS * depth, depth, lastAt: -Infinity, heard: 0, pos: Array.isArray(pos) ? pos.slice() : null, fake: false });
    return true;
  }
  // The size (0..1) of a drop allowed to tick at `t`, or 0 (none: no run,
  // or too soon after the last).
  function bleedTick(b, t) {
    if (!(b.until > t) || t < b.from) return 0;
    const u = (t - b.from) / (b.until - b.from), gap = DRIP_GAP_MS[0] + (DRIP_GAP_MS[1] - DRIP_GAP_MS[0]) * u * (1.2 - 0.4 * b.depth);
    if (t - b.lastAt < gap) return 0;
    b.lastAt = t;
    b.heard++;
    return Math.max(0.05, (0.4 + 0.6 * b.depth) * (1 - 0.8 * u));
  }
  // How deep a lodged blade was in (its blow's description), 0..1: soft
  // tissue and bone cut, for the drag as it comes out.
  function lodgedDepth(desc) {
    const t = desc && desc.tissue;
    if (!t) return 0.3;
    const soft = (t.skin || 0) + (t.fat || 0) + (t.muscle || 0) + (t.nerve || 0) + (t.organ || 0);
    return Math.min(1, 0.15 + (soft + 2 * (t.bone || 0)) / 50);
  }

  // 2. Movement. The turn rate (rad/s) between yaws `a` and `b` `dtMs` apart.
  function turnRate(a, b, dtMs) {
    if (!Number.isFinite(a) || !Number.isFinite(b) || !(dtMs > 0)) return 0;
    let d = (b - a) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    return Math.abs(d) / (dtMs / 1000);
  }
  // A weapon's tip (world m) on the place: `tip` now and `prev` `dtMs`
  // before: { surface floor | wall, speed m/s } when it is at or within
  // SCRAPE_FLOOR of a top, or within SCRAPE_WALL of a side (Place.outPoint:
  // the arena, slice 1; `place` the place, Place.current() when not given),
  // and moving at SCRAPE_SPEED or more; else null.
  const SCRAPE_FLOOR = 0.02, SCRAPE_WALL = 0.03, SCRAPE_SPEED = 0.5;
  function scrapeOf(tip, prev, dtMs, place) {
    if (!Array.isArray(tip) || !Array.isArray(prev) || !(dtMs > 0)) return null;
    if (![0, 1, 2].every((k) => Number.isFinite(tip[k]) && Number.isFinite(prev[k]))) return null;
    const speed = Math.hypot(tip[0] - prev[0], tip[1] - prev[1], tip[2] - prev[2]) / (dtMs / 1000);
    if (speed < SCRAPE_SPEED || speed > 60) return null; // (a jump of a frame's pose is no scrape)
    const P = window.Place, o = P.outPoint(place && typeof place === "object" ? place : P.current(), tip);
    if (o.surface === "floor" && o.depth >= P.SKIN - SCRAPE_FLOOR) return { surface: "floor", speed };
    if (o.surface === "wall" && o.depth >= P.SKIN - SCRAPE_WALL) return { surface: "wall", speed };
    return null;
  }

  // 3. The listener's own body. Its strain, 0..1: the worse of how hurt it
  // is and how winded. Hurt: the share of its voxels gone (`lost`, 0..1,
  // against the most seen) past LOST_FROM, full at LOST_FULL, plus each
  // capability lost (`caps`, Mortal's bits: a hand that does not grasp
  // CAP_GRASP, a leg that does not stand CAP_STAND). Winded: 1 − `strength`
  // (Wind.strength: 0 gasping), × WINDED. No pain system feeds it.
  const LOST_FROM = 0.02, LOST_FULL = 0.22, CAP_GRASP = 0.15, CAP_STAND = 0.25, WINDED = 0.8;
  // Blood, slice 3: with `pain` (0..1, Pain.strain: pain and blood lost)
  // that is the hurt, in place of the stand-ins (voxels lost, capabilities).
  function strainOf({ lost = 0, caps = null, strength = 1, pain = null } = {}) {
    let hurt = Number.isFinite(pain) ? Math.max(0, Math.min(1, pain)) : Number.isFinite(lost) ? Math.max(0, Math.min(1, (lost - LOST_FROM) / (LOST_FULL - LOST_FROM))) : 0;
    if (!Number.isFinite(pain) && Number.isInteger(caps)) {
      const gone = (b) => ((caps >> b) & 1) === 0;
      hurt += (gone(0) ? CAP_GRASP : 0) + (gone(1) ? CAP_GRASP : 0) + (gone(2) ? CAP_STAND : 0) + (gone(3) ? CAP_STAND : 0);
    }
    const winded = Number.isFinite(strength) ? WINDED * (1 - Math.max(0, Math.min(1, strength))) : 0;
    return Math.min(1, Math.max(hurt, winded));
  }
  // `prev` eased toward `target` over `dtMs`: rising within about RISE_MS,
  // falling within about FALL_MS (a heart slows after the fight, not at once).
  const STRAIN_RISE_MS = 500, STRAIN_FALL_MS = 3000;
  function ease(prev, target, dtMs) {
    const p = Number.isFinite(prev) ? prev : 0, ms = Math.max(0, Math.min(200, dtMs || 0));
    const k = 1 - Math.exp(-ms / (target > p ? STRAIN_RISE_MS : STRAIN_FALL_MS));
    const v = p + (target - p) * k;
    return Math.abs(v - target) < 1e-4 ? target : v;
  }
  // How closed the mix is (0 open .. 1 closed) at `strain` for a listener
  // whose state is `state` (Mortal.state's: alive | unconscious | dead):
  // nothing until MUFFLE_FROM, then up to MUFFLE_MOST at full strain; out
  // cold MUFFLE_OUT, dead MUFFLE_DEAD.
  const MUFFLE_FROM = 0.3, MUFFLE_MOST = 0.5, MUFFLE_OUT = 0.8, MUFFLE_DEAD = 0.9;
  function muffleOf(strain, state = "alive") {
    if (state === "dead") return MUFFLE_DEAD;
    const s = Number.isFinite(strain) ? strain : 0;
    const a = s <= MUFFLE_FROM ? 0 : MUFFLE_MOST * Math.min(1, (s - MUFFLE_FROM) / (1 - MUFFLE_FROM));
    return state === "unconscious" ? Math.max(MUFFLE_OUT, a) : a;
  }
  // The heartbeat: whether one is due at `t` (ms) at `strain` (`h`, the
  // caller's: { nextAt }), and its bpm; 0 silent (below HEART_FROM, or not
  // yet). From HEART_BPM[0] at HEART_FROM to [1] at full strain.
  const HEART_FROM = 0.35, HEART_BPM = [72, 150];
  const heart = () => ({ nextAt: 0 });
  function heartDue(h, strain, t) {
    if (!(strain >= HEART_FROM)) {
      h.nextAt = 0;
      return 0;
    }
    const bpm = HEART_BPM[0] + (HEART_BPM[1] - HEART_BPM[0]) * Math.min(1, (strain - HEART_FROM) / (1 - HEART_FROM));
    if (h.nextAt && t < h.nextAt) return 0;
    h.nextAt = t + 60000 / bpm;
    return bpm;
  }

  // 4. More voice. The pleading clone: a whimper or a shaky breath now
  // and then while its plead (or cower) weight is PLEAD_FROM or more and
  // it is `alive`: the first PLEAD_FIRST_MS (+ up to as much again) in,
  // then every PLEAD_GAP_MS (+ up to PLEAD_MORE_MS). `rand` () → 0..1.
  // Returns the gesture (whimper | shiver) or null.
  const PLEAD_FROM = 0.4, PLEAD_FIRST_MS = 350, PLEAD_GAP_MS = 1300, PLEAD_MORE_MS = 2200, SHIVER_SHARE = 0.4;
  const plead = () => ({ nextAt: 0 });
  function pleadDue(p, weight, alive, t, rand = Math.random) {
    if (!alive || !(weight >= PLEAD_FROM)) {
      p.nextAt = 0;
      return null;
    }
    if (!p.nextAt) {
      p.nextAt = t + PLEAD_FIRST_MS * (1 + rand());
      return null;
    }
    if (t < p.nextAt) return null;
    p.nextAt = t + PLEAD_GAP_MS + PLEAD_MORE_MS * rand();
    return rand() < SHIVER_SHARE ? "shiver" : "whimper";
  }
  // Laboured breathing that carries on: a breath in as the body's breath
  // cycle (Wind.breath's `phase`, 0..1) wraps, out as it passes half,
  // while its `effort` (the breath's, following the wind) is PANT_FROM or
  // more, never while it `gasping` (the gasp has its own sound) nor within
  // PANT_AFTER_GASP_MS after, nor sooner than PANT_GAP_MS after the last.
  // (`br`: the caller's { phase, lastAt, gaspAt }.) Returns { inhale,
  // intensity 0..1 } or null.
  const PANT_FROM = 0.35, PANT_AFTER_GASP_MS = 700, PANT_GAP_MS = 260;
  const breathing = () => ({ phase: null, lastAt: -Infinity, gaspAt: -Infinity });
  function breathingDue(br, phase, effort, gasping, t) {
    const prev = br.phase;
    br.phase = Number.isFinite(phase) ? phase : null;
    if (gasping) {
      br.gaspAt = t;
      return null;
    }
    if (prev === null || br.phase === null || !(effort >= PANT_FROM) || t - br.gaspAt < PANT_AFTER_GASP_MS || t - br.lastAt < PANT_GAP_MS) return null;
    const inhale = br.phase < prev, exhale = prev < 0.5 && br.phase >= 0.5;
    if (!inhale && !exhale) return null;
    br.lastAt = t;
    return { inhale, intensity: Math.min(1, (effort - PANT_FROM) / (1 - PANT_FROM)) };
  }
  // Which shape of a cry (`gesture` effort | hit | severed) body `body`
  // makes: weighted (SHAPES), never the one it made last for that gesture
  // (`last`: a Map the caller keeps). Other gestures: null.
  const SHAPES = { effort: [4, 3, 2, 2], hit: [4, 3, 2, 2], severed: [4, 3, 2, 2] };
  function shapeOf(last, body, gesture, rand = Math.random) {
    const w = SHAPES[gesture];
    if (!w) return null;
    const k = `${body}:${gesture}`, prev = last.get(k);
    let sum = 0;
    for (let i = 0; i < w.length; i++) if (i !== prev) sum += w[i];
    let r = rand() * sum, pick = w.length - 1;
    for (let i = 0; i < w.length; i++) {
      if (i === prev) continue;
      if (r < w[i]) { pick = i; break; }
      r -= w[i];
    }
    if (pick === prev) pick = (prev + 1) % w.length;
    last.set(k, pick);
    return pick;
  }

  // The description of a `kind` noise at `pos` made by body `by` at `t`,
  // with the call site's `detail` facts (an object, or nothing). `detail.by`,
  // when given, names the body that made it where the noise's own `by` does
  // not (a blow's and a clash's attacker). Returns null without a position.
  function describe(kind, pos, by = 0, t = 0, detail) {
    if (!Array.isArray(pos) || pos.length < 3 || !pos.every((v) => Number.isFinite(v))) return null;
    const d = detail && typeof detail === "object" ? detail : {};
    const who = Number.isInteger(d.by) ? d.by : Number.isInteger(by) ? by : 0;
    const base = { kind: String(kind), pos: [pos[0], pos[1], pos[2]], by: who, t: Number.isFinite(t) ? t : 0 };
    const facts = FACTS[kind];
    return facts ? { ...base, ...facts(d) } : base;
  }

  // Where a sound at world `pos` is for a listener whose view matrix is
  // `view` (Mat.lookAt's, column-major: the camera): `dist` (m), `pan`
  // (-1 left .. 1 right), `gain` (1 near, falling with distance) and
  // `behind` (0 ahead .. 1 straight behind). With no view: centred, full.
  function place(pos, view) {
    if (!view || view.length < 16 || !pos) return { dist: 0, pan: 0, gain: 1, behind: 0 };
    const x = view[0] * pos[0] + view[4] * pos[1] + view[8] * pos[2] + view[12];
    const y = view[1] * pos[0] + view[5] * pos[1] + view[9] * pos[2] + view[13];
    const z = view[2] * pos[0] + view[6] * pos[1] + view[10] * pos[2] + view[14];
    const dist = Math.hypot(x, y, z);
    // (within half a metre it is about the head: barely panned)
    const side = dist > 1e-6 ? x / Math.max(dist, 0.5) : 0;
    const pan = Math.max(-1, Math.min(1, side)) * 0.8;
    const gain = 1 / (1 + Math.max(0, dist - 1) * 0.22);
    const behind = dist > 1e-6 ? Math.max(0, z / dist) : 0; // (+z in view space is behind the camera)
    return { dist, pan, gain, behind };
  }

  // (carry) What stands between a sound at world `pos` and the listener
  // whose view matrix is `view`, in the built place `b` (Place.current()
  // when not given): 0 a clear line; 0.5 the straight line is blocked but
  // one from OVER_M above the sound is clear (a low wall, a rail, a rise of
  // ground: the sound bends over it); 1 walled off (another room, the
  // keep's far side, under the floor). A ray a couple of metres at a time,
  // stopping short of either end; voices are few, so it is cheap enough.
  const OVER_M = 1.6, PATH_PIECE = 2;
  function pathOf(pos, view, b) {
    const P = window.Place, ear = listenerAt(view);
    const place = b || (P && P.current ? P.current() : null);
    if (!P || !place || !ear || !Array.isArray(pos)) return 0;
    const blocked = (from) => {
      const d = [ear[0] - from[0], ear[1] - from[1], ear[2] - from[2]], len = Math.hypot(d[0], d[1], d[2]);
      if (len < 1) return false;
      const u = d.map((v) => v / len), start = from.map((v, k) => v + u[k] * 0.3);
      try {
        return !!P.ray(place, start, u, len - 0.6, PATH_PIECE);
      } catch {
        return false;
      }
    };
    if (!blocked(pos)) return 0;
    return blocked([pos[0], pos[1] + OVER_M, pos[2]]) ? 1 : 0.5;
  }

  // (the sound pass, slice 1) Where the listener whose view matrix is
  // `view` stands (the camera's position, world m), or null with no view.
  function listenerAt(view) {
    if (!view || view.length < 16) return null;
    const t0 = view[12], t1 = view[13], t2 = view[14];
    return [-(view[0] * t0 + view[1] * t1 + view[2] * t2), -(view[4] * t0 + view[5] * t1 + view[6] * t2), -(view[8] * t0 + view[9] * t1 + view[10] * t2)];
  }
  // (slice 1) The acoustics of built place `b` (Place's) for a listener at
  // `pos` (world m; null: the place's own): "ring" (the ladder's ring, all
  // inside its walls: long and stony), "room" (inside one of the plan's
  // rooms: the undercroft, a tower's or the mill's floors), else "field"
  // (the open field and the ruin: short and dry); null for no place.
  function acousticOf(b, pos) {
    const plan = b && b.plan;
    if (!plan) return null;
    if (plan.anchors && typeof plan.anchors.has === "function" && plan.anchors.has("bell")) return "ring";
    if (Array.isArray(pos) && Array.isArray(plan.rooms)) {
      const mm = pos.map((v) => v * 1000);
      for (const r of plan.rooms) {
        const x = r.box;
        if (mm[0] >= x[0] && mm[0] <= x[3] && mm[1] >= x[1] && mm[1] <= x[4] && mm[2] >= x[2] && mm[2] <= x[5]) return "room";
      }
    }
    return "field";
  }

  return {
    KINDS, HELD_KINDS, bowKindOf, feedOf, RUN_SPEED, VOICE_GAP_MS, MATERIALS, MATTER, SPEAKERS, FALLS, describe, place, speakerOf, listenerAt, acousticOf, pathOf,
    tally, noteChange, notePiece, tissueOf, census, peakOf, partState, momentumOf, cryOf, effortOf, voiceDue,
    stepWeight, partAt, strikingPart, metPart, itemFacts, clashOf, clashMomentum, fleshGrams, fallCause, deathOf,
    lengthOf, // (the sound pass, slice 3: a row's reach, mm, for a swing's whoosh)
    // (extra layers)
    due, bleedDepth, bleed, bleedOpen, bleedTick, lodgedDepth, turnRate, scrapeOf, strainOf, ease, muffleOf, heart, heartDue,
    plead, pleadDue, breathing, breathingDue, shapeOf, SHAPES,
    DEEP_SOFT, HEART_FROM, PLEAD_FROM, PANT_FROM, MUFFLE_FROM,
  };
})();
