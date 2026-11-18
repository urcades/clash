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
window.SoundEvents = (() => {
  const KINDS = ["step", "swing", "blow", "clash", "fall", "drop", "swap", "breath", "voice"];
  const CONTACTS = ["edge", "point", "blunt"];
  const PART_STATES = ["intact", "opened", "bone", "nearly"];
  const GESTURES = ["effort", "hit", "severed", "death"];
  // (slice 3) the materials an item's parts are made of, as the `arms`
  // frame names them (game/src/arms.rs), and "flesh" for a bare fist
  const MATERIALS = ["steel", "iron", "wood", "leather", "padding", "flesh"];
  // (slice 4) how a body went down, and how a death is voiced: a cry cut
  // off (the head taken) or a failing breath with a rattle
  const FALLS = ["dead", "unconscious", "legless"];
  const DEATH_STYLES = ["cut", "rattle"];
  // (horizontal m/s above which a body's steps are a run when the call site
  // does not say: the clone's standing walk is 1.6, a run several times it;
  // the voice's reading only, not a rule of the game)
  const RUN_SPEED = 2.5;
  // a `pieces` line's kind (Pieces.BODY, the limb kind, Pieces.ITEM) as what fell
  const DROPPED = { 0: "body", 1: "part", 2: "item" };

  const num = (v) => (Number.isFinite(v) ? v : null);
  const str = (v) => (typeof v === "string" && v ? v : null);
  const mat = (v) => (MATERIALS.includes(v) ? v : null);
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
    };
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
    return Math.round(w * 1000) / 1000;
  }
  // A swing begun: the weapon (its row name), light or heavy, held to
  // charge, its windup (ms: the whoosh comes as the blade moves), its
  // charge so far. (later: the blade's speed, the attacker's wind)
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
    };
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
      gesture: GESTURES.includes(d.gesture) ? d.gesture : null,
      intensity: unit(d.intensity) ?? 0.5,
      breathy: unit(d.breathy) ?? 0,
      light: !!d.light,
      style: DEATH_STYLES.includes(d.style) ? d.style : null,
      cause: str(d.cause),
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
  function fall(d) {
    return { cause: FALLS.includes(d.cause) ? d.cause : null };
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
    };
  }
  // A weapon taken, put down, stowed or drawn; (slice 3) the item, its
  // main part's `material`, whether it is a `shield`, its `weight` (g).
  function swap(d) {
    const action = ["take", "put", "stow", "draw"].includes(d.action) ? d.action : null;
    return { action, item: str(d.item), material: mat(d.material), shield: !!d.shield, weight: num(d.weight) };
  }
  // A body heard breathing: today only a gasp is heard (Wind.heard).
  function breath(d) {
    return { effort: str(d.effort) || "gasp" };
  }

  const FACTS = { step, swing, blow, clash, fall, drop, swap, breath, voice };

  // ---- a blow's facts, from what reached the browser ----
  // The server's tissue index (game/src/schema.rs Tissue: 0 Skin, 1 Fat,
  // 2 Muscle, 3 Bone, 4 Nerve, 5 Brain, 6 Heart, 7 Lung, 8 Gut, 9 Armor,
  // 10/11 the eyes) to the tally's groups.
  const GROUP = ["skin", "fat", "muscle", "bone", "nerve", "organ", "organ", "organ", "organ", "armor", "organ", "organ"];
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
  function deathOf(row, aware = true) {
    const cause = row && typeof row.cause === "string" ? row.cause : null;
    if (cause === "brain") return null;
    if (cause === "head") return aware ? { gesture: "death", style: "cut", intensity: 0.7, cause } : null;
    return { gesture: "death", style: "rattle", intensity: aware ? 0.6 : 0.35, cause };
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

  return {
    KINDS, RUN_SPEED, VOICE_GAP_MS, MATERIALS, FALLS, describe, place,
    tally, noteChange, notePiece, tissueOf, census, peakOf, partState, momentumOf, cryOf, effortOf, voiceDue,
    stepWeight, partAt, strikingPart, metPart, itemFacts, clashOf, clashMomentum, fleshGrams, fallCause, deathOf,
  };
})();
