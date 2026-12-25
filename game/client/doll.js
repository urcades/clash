// The TAB paper doll (the readout and bodies, slice 5): your body as felt
// and what you hold, wear and carry, worked by the mouse. The game keeps
// running while it is open. No bars and no numbers: where it hurts, what
// bleeds and what won't work are marks and words on the doll; your build
// and your state are words.
//
// Every action sends the line its key sends in the world and takes the
// same time; the server refuses by the same body rules (a hand that can't
// grip can't), and a refusal is said in felt words (refusalWords).
//
//   Doll.create() → s (the screen's state)
//   Doll.build(figures) → words for your build ("lean, strong, ...")
//   Doll.state(snap, o) → words for the state of the whole ("short of
//     breath", "faint", "in a fury", "burning", ...), from Readout.snap's
//     and { gasping, oiled, cold (weather, slice 6: Cold.stages) }; the
//     view's `cold` also tints chilled hands and feet blue
//   Doll.partWords(part, view) → the words on a part ("a deep cut, bleeding
//     hard", "cracked", "won't close")
//   Doll.hurt(view) → Map part → warmth 0..1 (drawn as a tint, never shown)
//   Doll.marks(view, origins) → [{ kind "wound" | "arrow", seq | arrow,
//     part, at [x y z body voxels], pumps, wrapped, can }]
//   Doll.wrappable(w, grasp) / pullable(a, grasp): the server's reach rule
//   Doll.gear(view) → { hands, sheath, back, belt, quiver, armour, feet }
//   Doll.act(from, to, view) → { lines: [{ line, after }], strap } or
//     { refuse }: what a drag asks (from/to: { kind "hand" | "sheath" |
//     "back" | "belt" | "worn" | "feet" | "doll" | "away", hand, slot,
//     piece, id })
//   Doll.refusalWords(message) → felt words for a refused line
//   Doll.strapFrame(st, { held, can, abandon, now, ms, body, what, target })
//     → the line to send now (`strip`/`wear`, `-done`, `-stop`), one rule
//     for both bodies (the clone sheds plate in water by it)
//   Doll.strapMs(values, hands) → a piece's time, ms
//   Doll.heaviest(worn, cellsOf) → the piece to shed first (its kind's most
//     voxels, plate counting most)
//   Doll.project(set, origins, yaw, look, shell) → { cells, lo, hi }: the
//     doll seen turned by `yaw` (body-space cells, nearest last)
//   Doll.mount(s, handlers) / draw(s, view, now) / setOpen(s, open): the
//     DOM overlay (browser only)
window.Doll = (() => {
  const PARTS = ["head", "neck", "chest", "hips", "left upper arm", "left forearm", "left hand", "left fingers", "right upper arm", "right forearm", "right hand", "right fingers", "left leg", "left foot", "right leg", "right foot"];
  const PIECES = ["helmet", "gorget", "cuirass", "fauld", "left upper arm", "right upper arm", "left forearm", "right forearm", "left gauntlet", "right gauntlet", "left thigh", "right thigh", "left shin", "right shin", "left boot", "right boot"];
  // (creatures, slice 4: the automaton's works plate, bolted on)
  const SUITS = ["none", "cloth", "mail", "light-plate", "heavy-plate", "works-plate", "power-armour"];
  const SUIT_WORDS = ["", "padded", "mail", "light plate", "heavy plate", "works plate"];
  // the pieces taken together (the server's armour::KINDS)
  const KINDS = [[0], [1], [2], [3], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13], [14, 15]];
  const kindOf = (p) => KINDS.find((k) => k.includes(p)) || [p];
  // caps bits (caps.rs)
  const GRASP_LEFT = 0, GRASP_RIGHT = 1, EYE_LEFT = 6, EYE_RIGHT = 7;
  const STRIP = 0, WEAR = 1;
  const AGAIN_MS = 400; // after a strap, the next starts no sooner (Belt's)
  const ROLL = "roll";
  // (inventory, slice 3: the pack's place and its times, as the server's gear.rs)
  const PACK_SPOT = 3, REACH_MS = 1500, WEAR_MS = 2000;
  // (inventory, the carried slots: every body's own, and each pack's, as
  // the server's gear.rs POCKETS and pack_slots)
  const POCKETS = 8, PACK_SLOTS = { pack: 8, rucksack: 16 };
  const packSlots = (kind) => PACK_SLOTS[kind] || 0;
  const NAMES = { frag: "grenade", broadsword: "sword", "morning-star": "morning star", gloves: "gloves", "oil-pot": "oil pot", roll: "bandage roll" };
  const weaponWord = (id) => (!id ? "" : Object.hasOwn(NAMES, id) ? NAMES[id] : id.replace(/-/g, " "));
  const pieceWord = (piece, suit) => `${SUIT_WORDS[suit] ? `${SUIT_WORDS[suit]} ` : ""}${PIECES[piece] || "piece"}`;
  // the arm a part is on (hand and fingers too): 0 left, 1 right, null
  const sideOf = (p) => (p >= 4 && p <= 7 ? 0 : p >= 8 && p <= 11 ? 1 : null);
  // (weather, slice 6) the parts the cold shows on first: hands, fingers, feet
  const COLD_PARTS = new Set([6, 7, 10, 11, 13, 15]);

  const create = () => ({ open: false, page: "body", yaw: 0, hold: null, drag: null, msg: null, dom: null, drawnKey: null, view: null });

  // ---- words ----
  function build(f) {
    const n = (v) => (Number(v) > 0 ? Number(v) : 1000);
    if (!f) f = {};
    const out = [];
    const frame = n(f.frame), muscle = n(f.muscle), fat = f.fat === undefined || f.fat === null ? 1000 : Number(f.fat), endurance = n(f.endurance), speed = n(f.speed);
    out.push(frame < 900 ? "slight of frame" : frame > 1120 ? "big-boned" : "middling of frame");
    out.push(fat < 450 ? "lean" : fat > 1500 ? "heavy" : fat > 1150 ? "thick-set" : "neither lean nor heavy");
    out.push(muscle >= 3000 ? "mighty" : muscle > 1300 ? "strong" : muscle < 500 ? "weak" : muscle < 800 ? "wiry" : "fairly strong");
    out.push(endurance > 1350 ? "long-winded" : endurance < 750 ? "short-winded" : "of fair wind");
    out.push(speed > 1100 ? "quick" : speed < 900 ? "slow" : "of fair speed");
    return out;
  }

  function state(snap, o = {}) {
    const out = [];
    if (!snap) return out;
    if (snap.caps !== null && !((snap.caps >> 5) & 1)) return ["dead"];
    if (snap.posture === 4) out.push("limp");
    else if (snap.posture >= 5) out.push(snap.posture === 8 ? "getting up" : snap.posture === 7 ? "crawling" : snap.posture === 6 ? "rolling" : "on the ground");
    else if (snap.posture === 1) out.push("on a knee");
    else if (snap.posture === 3) out.push("dragging yourself");
    if (snap.breathless) out.push("you can't breathe");
    else if (o.gasping) out.push("short of breath");
    if (snap.bloodPm <= snap.faintPm + 80) out.push("faint");
    else if (snap.bloodPm <= snap.woozyPm) out.push("light-headed");
    if (snap.surge) out.push("in a fury");
    else if (snap.crash) out.push("drained");
    if (snap.retching) out.push("retching");
    if (snap.aflame) out.push("burning");
    else if (o.oiled) out.push("oiled");
    if (snap.under) out.push("under water");
    else if (o.wet) out.push("soaked");
    // (weather, slice 6: the cold, by its stage: Cold.stages)
    if (o.cold && o.cold.numb > 0) out.push("numb with cold");
    else if (o.cold && o.cold.tired > 0) out.push("chilled through");
    else if (o.cold && o.cold.shiver > 0) out.push("shivering");
    if (!out.length) out.push("steady");
    return out;
  }

  // a wound's words by its size, class and what was done to it
  function woundWords(w) {
    if (w.severed) return "cut off";
    const size = w.size | 0;
    let what = size >= 9 ? "a deep wound" : size >= 4 ? "a wound" : "a small wound";
    if (w.core) what = "a wound to the heart";
    let bleed = "";
    if (w.drain > 0) bleed = w.artery || w.cls >= 1 ? ", blood pumping" : w.drain > 40000 ? ", bleeding hard" : ", bleeding";
    else if (w.rolls > 0) bleed = ", wrapped";
    else bleed = ", closed";
    if (w.rolls > 0 && w.drain > 0) bleed += " through the bands";
    if (w.plugged) bleed += ", an arrow in it";
    return what + bleed;
  }

  // the parts a caps part bit leaves useless, in words
  function wontWords(part) {
    if (part === 6 || part === 7 || part === 10 || part === 11) return "won't close";
    if (part >= 12) return "won't bear weight";
    if (part >= 4) return "won't lift";
    if (part === 0) return "numb";
    return "useless";
  }

  function partWords(part, view) {
    const out = [];
    for (const w of view.wounds || []) if (w.part === part) out.push(woundWords(w));
    // (creatures, slice 4: a level 3 is a jammed joint, a machine's)
    // (fix-ups, call 5: the chest's are ribs, the head's the skull)
    const ribs = (view.breaks || []).filter((b) => b.part === part && part === 2).length;
    if (ribs) out.push(ribs > 1 ? `${["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][ribs - 2] || "many"} ribs broken` : "a rib broken");
    for (const b of view.breaks || []) if (b.part === part && part !== 2) out.push(`${part === 0 ? "skull " : part === 12 || part === 14 ? (b.segment === 1 ? "shin " : "thigh ") : ""}${b.level === 3 ? (part === 0 ? "jammed" : "out of joint")  : b.level >= 2 ? (part === 0 ? "crushed" : "broken") : "cracked"}`);
    for (const a of view.arrows || []) if (a.part === part) out.push("an arrow in it");
    // (cords) a cut tendon (the part still moves) and a numb part
    if ((view.cut >> part) & 1) out.push(part === 5 || part === 9 ? "wrist tendons cut, won't grip" : part === 13 || part === 15 ? "heel cord cut, won't bear weight" : "hamstring cut, won't bear weight");
    if (Number.isInteger(view.parts) && !((view.parts >> part) & 1)) out.push(wontWords(part));
    if ((view.numb >> part) & 1 && part !== 0) out.push("numb");
    if (part === 0 && Number.isInteger(view.caps)) {
      const l = (view.caps >> EYE_LEFT) & 1, r = (view.caps >> EYE_RIGHT) & 1;
      if (!l && !r) out.push("blind");
      else if (!l) out.push("the left eye dark");
      else if (!r) out.push("the right eye dark");
    }
    return out;
  }

  // how much each part hurts, 0..1, for the warm tint (never shown as such)
  function hurt(view) {
    const out = new Map();
    const add = (p, x) => out.set(p, Math.min(1, (out.get(p) || 0) + x));
    for (const w of view.wounds || []) add(w.part, w.severed ? 1 : 0.25 + Math.min(0.5, (w.size | 0) / 16) + (w.drain > 0 ? 0.15 : 0));
    for (const b of view.breaks || []) add(b.part, b.level >= 2 ? 0.7 : 0.4);
    for (const a of view.arrows || []) add(a.part, 0.35);
    return out;
  }

  // Whether a working hand (`grasp`: { left, right }) reaches part `p`: any
  // hand but one on the part's own arm (bandage::reaches).
  function reaches(p, grasp) {
    const g = [!!(grasp && grasp.left), !!(grasp && grasp.right)], side = sideOf(p);
    return side === null ? g[0] || g[1] : g[1 - side];
  }
  const wrappable = (w, grasp) => !!w && w.drain > 0 && !w.core && !w.plugged && reaches(w.part, grasp);
  const pullable = (a, grasp) => !!a && reaches(a.part, grasp);

  // The marks on the doll: each open wound and each lodged arrow at its
  // place in the rest pose (body voxels).
  function marks(view, origins) {
    const out = [];
    const at = (part, cell) => {
      const o = (origins && origins[part]) || [0, 0, 0];
      return [o[0] + cell[0], o[1] + cell[1], o[2] + cell[2]];
    };
    for (const w of view.wounds || []) {
      if (!w.cell) continue;
      const open = w.drain > 0 || w.rolls > 0 || w.severed;
      if (!open) continue;
      out.push({ kind: "wound", seq: w.seq, part: w.part, at: at(w.part, w.cell), pumps: w.drain > 0 && (!!w.artery || w.cls >= 1), bleeds: w.drain > 0, wrapped: w.rolls > 0, can: wrappable(w, view.grasp) && (view.belt || []).length > 0, words: woundWords(w) });
    }
    for (const a of view.arrows || []) {
      if (!a.cell) continue;
      out.push({ kind: "arrow", arrow: a.arrow, part: a.part, at: at(a.part, a.cell), dir: a.dir, can: pullable(a, view.grasp), words: "an arrow" });
    }
    return out;
  }

  // ---- gear ----
  function gear(view) {
    const hands = [0, 1].map((h) => {
      const x = view.holds ? view.holds[h] : null;
      return { hand: h, item: x ? x.item : null, weapon: x ? x.weapon : null, both: !!(x && view.holds[1 - h] && view.holds[1 - h].item === x.item), works: h === 0 ? !!(view.grasp && view.grasp.left) : !!(view.grasp && view.grasp.right) };
    });
    return {
      hands,
      sheath: view.stowed && view.stowed.weapon ? { item: view.stowed.item, weapon: view.stowed.weapon } : null,
      back: view.back && view.back.weapon ? { item: view.back.item, weapon: view.back.weapon } : null,
      belt: (view.belt || []).map((r) => ({ slot: r.slot, item: r.item, weapon: ROLL })).concat((view.pouches || []).map((r) => ({ slot: r.slot, item: r.item, weapon: r.weapon }))).sort((a, b) => a.slot - b.slot),
      // (inventory, slice 1: the right hip, spot 0, and the back strap, 1)
      hung: [0, 1, 2, 3].map((spot) => { const h = (view.hung || []).find((r) => r.spot === spot); return h ? { spot, item: h.item, weapon: h.weapon } : null; }),
      quiver: view.quiver || 0,
      // (inventory, slice 3: what is in the worn pack, by room)
      pack: (view.pack || []).slice().sort((a, b) => a.n - b.n),
      // (inventory, the carried slots: what is in your own, by slot)
      carried: (view.carried || []).slice().sort((a, b) => a.n - b.n),
      armour: (view.armour || []).slice().sort((a, b) => a.piece - b.piece),
      feet: (view.feet || []).slice(),
    };
  }

  // A free hand that grasps (the right first), or null.
  function freeHand(view) {
    const g = gear(view);
    for (const h of [1, 0]) if (g.hands[h].works && !g.hands[h].item) return h;
    return null;
  }

  // What a drag from `from` onto `to` asks.
  function act(from, to, view, moveMs = 500) {
    if (!from || !to) return null;
    const g = gear(view);
    const one = (line) => ({ lines: [{ line, after: 0 }] });
    if (from.kind === "hand") {
      const held = g.hands[from.hand];
      if (!held.item) return null;
      if (to.kind === "sheath") return held.weapon === ROLL ? { refuse: "A roll goes on the belt." } : one(`stow 1 ${from.hand}`);
      // (inventory, slice 1: a roll or any small thing; the server judges the size)
      if (to.kind === "belt") return one(`belt 1 ${from.hand}`);
      if (to.kind === "hung") return held.weapon === ROLL ? { refuse: "A roll goes on the belt." } : one(`hang 1 ${from.hand} ${to.spot}`);
      // (inventory, slice 3: into the worn pack)
      if (to.kind === "pack") return view.wornPack ? one(`pack 1 ${from.hand}`) : { refuse: "You wear no pack." };
      // (the carried slots: into the first free one)
      if (to.kind === "carry") return one(`pocket 1 ${from.hand}`);
      if (to.kind === "away") return one(`put 1 ${from.hand} feet`);
      if (to.kind === "hand" && to.hand !== from.hand) {
        // (gun stances: what fits one hand only goes to the other one)
        if (!held.both && view.oneHanded && view.oneHanded(held.weapon) && !g.hands[to.hand].item) return one(`pass 1 ${to.hand}`);
        return one(held.both ? "grip 1 1" : "grip 1 2");
      }
      return null;
    }
    if (from.kind === "sheath" || from.kind === "back") {
      const what = from.kind === "sheath" ? g.sheath : g.back;
      if (!what) return null;
      if (to.kind === "hand") return one(`draw 1 ${to.hand}`);
      if (to.kind === "away") {
        const h = freeHand(view);
        if (h === null) return { refuse: "You have no free hand." };
        return { lines: [{ line: `draw 1 ${h}`, after: 0 }, { line: `put 1 ${h} feet`, after: moveMs + 60 }] };
      }
      return null;
    }
    // (inventory, slice 1: from the right hip or the back strap)
    if (from.kind === "hung") {
      if (!g.hung[from.spot]) return null;
      if (to.kind === "hand") return one(`unhang 1 ${from.spot} ${to.hand}`);
      if (to.kind === "away") {
        const h = freeHand(view);
        if (h === null) return { refuse: "You have no free hand." };
        // (slice 3: a pack takes WEAR_MS to come off)
        return { lines: [{ line: `unhang 1 ${from.spot} ${h}`, after: 0 }, { line: `put 1 ${h} feet`, after: (from.spot === PACK_SPOT ? WEAR_MS : moveMs) + 60 }] };
      }
      return null;
    }
    // (inventory, slice 3: out of the worn pack, a reach of REACH_MS; the
    // carried slots: out of your own, a quick reach. Anywhere else but a
    // hand, through a free hand)
    if (from.kind === "pack" || from.kind === "carry") {
      const list = from.kind === "pack" ? g.pack : g.carried;
      const r = list.find((x) => x.n === from.n);
      if (!r) return null;
      const out = (h) => `${from.kind === "pack" ? "unpack" : "unpocket"} 1 ${from.n} ${h}`, ms = from.kind === "pack" ? REACH_MS : moveMs;
      if (to.kind === "hand") return one(out(to.hand));
      if (to.kind === from.kind) return null;
      const then = { away: (x) => `put 1 ${x} feet`, pack: (x) => (view.wornPack ? `pack 1 ${x}` : null), carry: (x) => `pocket 1 ${x}`, belt: (x) => `belt 1 ${x}`, hung: (x) => `hang 1 ${x} ${to.spot}`, sheath: (x) => `stow 1 ${x}` }[to.kind];
      if (!then) return null;
      const h = freeHand(view);
      if (h === null) return { refuse: "You have no free hand." };
      const next = then(h);
      if (next === null) return { refuse: "You wear no pack." };
      return { lines: [{ line: out(h), after: 0 }, { line: next, after: ms + 60 }] };
    }
    if (from.kind === "belt") {
      if (to.kind === "hand") return one(`unbelt 1 ${from.slot} ${to.hand}`);
      if (to.kind === "away") {
        const h = freeHand(view);
        if (h === null) return { refuse: "You have no free hand." };
        return { lines: [{ line: `unbelt 1 ${from.slot} ${h}`, after: 0 }, { line: `put 1 ${h} feet`, after: moveMs + 60 }] };
      }
      return null;
    }
    if (from.kind === "worn" && to.kind === "away") return { lines: [], strap: { what: STRIP, target: from.piece } };
    // (inventory, slice 4: a weapon lying taken up into a hand, or through a
    // free hand onto a place or into the pack: looting)
    // (the carried slots: a thing lying straight into a slot, no hand needed;
    // a parcel or the like only so)
    // (Ed 2026-12-21: and a loose armour piece, carried as spare armour)
    const armour = from.kind === "feet" && from.piece !== undefined;
    if (from.kind === "feet" && (from.weapon || from.stash || armour) && (to.kind === "carry" || (to.kind === "pack" && (from.stash || armour)))) return one(`stash 1 ${from.id}`);
    // (loot: a roll or a grenade lying, to its belt place; the server finds it)
    if (from.kind === "feet" && to.kind === "belt" && (from.stash === ROLL || from.stash === "frag")) return one(`stash 1 ${from.id}`);
    if (from.kind === "feet" && from.weapon) {
      const take = (h) => `swap floor ${from.id} ${h}`;
      if (to.kind === "hand") return one(take(to.hand));
      const h = freeHand(view);
      const then = { pack: (x) => (view.wornPack ? `pack 1 ${x}` : null), belt: (x) => `belt 1 ${x}`, hung: (x) => `hang 1 ${x} ${to.spot}`, sheath: (x) => `stow 1 ${x}` }[to.kind];
      if (!then) return null;
      if (h === null) return { refuse: "You have no free hand." };
      const next = then(h);
      if (next === null) return { refuse: "You wear no pack." };
      return { lines: [{ line: take(h), after: 0 }, { line: next, after: moveMs + 60 }] };
    }
    // (inventory, slice 2: a quiver lying is put on at once)
    if (from.kind === "feet" && to.kind === "doll" && from.quiver) return view.wornQuiver ? { refuse: "You wear a quiver already." } : one(`gear 1 ${from.id}`);
    // (inventory, slice 3: and a lying pack)
    if (from.kind === "feet" && to.kind === "doll" && from.pack) return view.wornPack ? { refuse: "You wear a pack already." } : one(`gear 1 ${from.id}`);
    if (from.kind === "feet" && to.kind === "doll") return { lines: [], strap: { what: WEAR, target: from.id, ...(from.piece !== undefined ? { piece: from.piece } : {}) } };
    return null;
  }

  function refusalWords(message) {
    const m = String(message || "");
    const hand = /hand ([01])/.exec(m), side = hand ? (hand[1] === "0" ? "left" : "right") : null;
    if (/no hand will close|no hand to|has no hand/.test(m)) return "Your hands won't close.";
    if (/bolted/.test(m)) return "Its plates are bolted on.";
    if (side && /(will not close|cannot grasp|won't close)/.test(m)) return `Your ${side} hand won't close.`;
    if (side && /is full/.test(m)) return `Your ${side} hand is full.`;
    if (side && /holds nothing/.test(m)) return `Your ${side} hand holds nothing.`;
    if (/still (stowing|drawing|recovering)/.test(m)) return "Not yet: your hands are busy.";
    if (/belt is full/.test(m)) return "The belt is full.";
    if (/fit in a pouch/.test(m)) return "That's too big for a pouch."; // (inventory, slice 1)
    if (/does not hang there/.test(m)) return "That doesn't hang there.";
    if (/quiver hangs there already/.test(m)) return "You wear a quiver already."; // (inventory, slice 2)
    if (/pack hangs there already/.test(m)) return "You wear a pack already."; // (inventory, slice 3)
    if (/pack is full/.test(m)) return "The pack is full.";
    if (/no pack is worn/.test(m)) return "You wear no pack.";
    if (/does not go in a pack/.test(m)) return "A pack doesn't go in a pack.";
    if (/slots are full/.test(m)) return "You've no room left to carry it."; // (the carried slots)
    if (/too small to carry/.test(m)) return "That's too small to carry.";
    if (/worn, not carried|put on, not carried/.test(m)) return "Put that on instead.";
    if (/nothing is in that slot/.test(m)) return "Nothing's there.";
    if (/hangs there already/.test(m)) return "Something hangs there already.";
    if (/nothing hangs there/.test(m)) return "Nothing hangs there.";
    if (/doesn't fit|does not fit/.test(m)) return "It doesn't fit."; // (creatures 1a)
    if (/already/.test(m)) return /stowed/.test(m) ? "Something is in the sheath already." : "You wear one already.";
    if (/cannot be wrapped|no wound it can wrap|no roll/.test(m)) return /no roll/.test(m) ? "You have no roll left." : "That can't be wrapped.";
    if (/no hand reaches/.test(m)) return "No hand reaches it.";
    if (/nothing is stowed/.test(m)) return "Nothing is in the sheath.";
    if (/lying|limp|rolling|crawling|rising|on the ground|down/.test(m) && /body \d+:/.test(m)) return "Not like this, on the ground.";
    if (/unconscious|dead|cannot strap|cannot wrap|cannot pull/.test(m)) return "You can't.";
    return "You can't do that now.";
  }

  // ---- the strap (taking armour off and putting it on), both bodies ----
  const strapCreate = () => ({ since: null, what: null, target: null, at: -Infinity });
  // (armour, finished) each kind's time against armour.strap_ms, per
  // mille, head to feet (the server's strap::KIND_PM)
  const KIND_PM = [500, 500, 1500, 1000, 1000, 750, 500, 1250, 750, 750];
  function strapMs(values, hands, piece) {
    const v = (k, d) => (values && Number.isFinite(values[k]) ? values[k] / 1000 : d);
    const ms = v("armour.strap_ms", 2000), one = v("bandage.one_hand_pm", 1600);
    const k = KINDS.findIndex((x) => x.includes(piece)), pm = k >= 0 ? KIND_PM[k] : 1000;
    return ((hands >= 2 ? ms : (ms * one) / 1000) * pm) / 1000;
  }
  function strapFrame(st, { held, can, abandon, now, ms, body, what, target }) {
    const verb = (w) => (w === STRIP ? "strip" : "wear");
    if (st.since !== null) {
      if (!held || abandon || !can || what !== st.what || target !== st.target) {
        const line = `${verb(st.what)}-stop ${body}`;
        st.since = null;
        return line;
      }
      if (now - st.since >= ms) {
        const line = `${verb(st.what)}-done ${body} ${st.target}`;
        st.since = null;
        st.at = now;
        return line;
      }
      return null;
    }
    if (held && can && !abandon && now - st.at >= AGAIN_MS && (what === STRIP || what === WEAR) && Number.isInteger(target)) {
      Object.assign(st, { since: now, what, target });
      return `${verb(what)} ${body} ${target}`;
    }
    return null;
  }
  const strapProgress = (st, now, ms) => (st.since === null ? null : Math.min(1, (now - st.since) / Math.max(1, ms)));

  // The piece to shed first of `worn` ([{ item, piece, suit }]): the kind
  // with the most weight in voxels (plate × 3, mail × 2, cloth × 1; the
  // cells' count by `cellsOf(item)`, else a whole kind counts its pieces).
  function heaviest(worn, cellsOf) {
    let best = null;
    const per = (suit) => (suit >= 3 ? 3 : suit === 2 ? 2 : 1);
    for (const k of KINDS) {
      const on = (worn || []).filter((w) => k.includes(w.piece));
      if (!on.length) continue;
      let weight = 0;
      for (const w of on) {
        const cells = cellsOf ? cellsOf(w.item) : null;
        weight += (cells ? cells.length : 100) * per(w.suit | 0);
      }
      if (!best || weight > best.weight) best = { piece: on[0].piece, weight };
    }
    return best ? best.piece : null;
  }

  // ---- the drawing ----
  // The doll seen turned by `yaw` (radians about +y; 0: from the front):
  // every exposed voxel of `set` (and of `shell`, plate's outer layer) lit
  // as Chooser.project lights it, at its turned body-space cell.
  function project(set, origins, yaw, look, shell) {
    const V = window.Voxels;
    const cells = [], lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    const c = Math.cos(yaw), s = Math.sin(yaw), L = [0.35, 0.55, 0.76];
    // (creatures 6: under a flush shell, the automaton's, a body voxel the
    // shell closes over on every side is drawn in the colour of the plate
    // beside it: turned, the doll's cells leave hairline gaps, and the
    // works would show through them)
    let closed = null;
    if (look && look.flush && shell && shell.voxels && shell.voxels.size) {
      closed = new Map();
      for (const one of [set, shell]) {
        for (const v of one.voxels.values()) {
          const o = origins[v.part] || [0, 0, 0];
          closed.set(`${v.x + o[0]},${v.y + o[1]},${v.z + o[2]}`, one === shell ? v.rgb : null);
        }
      }
    }
    const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const plateOver = (x, y, z) => {
      let rgb = null;
      for (const [a, b, d] of SIDES) {
        const k = `${x + a},${y + b},${z + d}`;
        if (!closed.has(k)) return null;
        rgb = rgb || closed.get(k);
      }
      return rgb;
    };
    for (const one of [set, shell]) {
      if (!one || !one.voxels || !one.voxels.size) continue;
      // (creatures 6: a flush shell, the automaton's, shaded on its body)
      const ex = V.exposed(one, origins, null, undefined, one === set ? look : look && look.flush ? { under: set } : undefined);
      for (let i = 0; i < ex.count; i++) {
        if (i >= ex.count - ex.caps) break;
        const part = ex.parts[i], o = origins[part] || [0, 0, 0];
        const x0 = o[0] + ex.positions[3 * i], y = o[1] + ex.positions[3 * i + 1], z0 = o[2] + ex.positions[3 * i + 2];
        const over = closed && one === set ? plateOver(x0, y, z0) : null;
        const x = x0 * c + z0 * s, z = -x0 * s + z0 * c;
        const n0 = [0, 1, 2].map((k) => ex.normals[3 * i + k] / 127);
        const n = [n0[0] * c + n0[2] * s, n0[1], -n0[0] * s + n0[2] * c];
        const lit = (0.42 + 0.58 * Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2])) * (0.55 + 0.45 * (ex.ao[i] / 255));
        const rgb = [0, 1, 2].map((k) => Math.min(255, Math.round((over ? over[k] : ex.colors[3 * i + k]) * lit)));
        cells.push({ x, y, z, rgb, part });
        lo[0] = Math.min(lo[0], x); hi[0] = Math.max(hi[0], x);
        lo[1] = Math.min(lo[1], y); hi[1] = Math.max(hi[1], y);
      }
    }
    cells.sort((a, b) => a.z - b.z);
    return { cells, lo, hi };
  }
  // A body-space point turned by `yaw`, as project turns cells.
  const turn = (p, yaw) => [p[0] * Math.cos(yaw) + p[2] * Math.sin(yaw), p[1], -p[0] * Math.sin(yaw) + p[2] * Math.cos(yaw)];

  const api = { PARTS, PIECES, SUITS, KINDS, KIND_PM, STRIP, WEAR, kindOf, pieceWord, weaponWord, create, build, state, woundWords, partWords, hurt, reaches, wrappable, pullable, marks, gear, act, refusalWords, strapCreate, strapMs, strapFrame, strapProgress, heaviest, project, turn };
  if (typeof document === "undefined") return api;

  // ---- the DOM overlay ----
  // (Ed, 2026-12-18: "update the tab menu significantly, to match the
  // overall typographic approach of the game, but to be a little more
  // easy/obvious to use... an inventory grid roughly shaped to the size of
  // the body... item visualizations can borrow from the in-game weapon/item
  // ui, but can use full color") The HUD's type (bar.js: 11 px monospace,
  // the dark shadow, small dim upper-case keys, faint rules); what you wear
  // as tiles laid out like a body, what you carry as tiles by where it
  // hangs, each item its own voxels side on in full colour; a drag carries
  // the tile under the cursor and lights where it can go.
  const FONT = "ui-monospace,Menlo,Consolas,monospace", TEXT = "#ece9e1", DIM = "rgba(236,233,225,0.55)", FAINT = "rgba(236,233,225,0.3)", GOLD = "#e8c46a", RED = "#ff8a70";
  const RULE = "rgba(255,255,255,0.22)", SHADOW = "0 1px 2px rgba(0,0,0,0.85),0 0 6px rgba(0,0,0,0.45)";
  const T = 52; // (px) a tile's side; a wide tile (a weapon's) is two and a gap
  const GAP = 6, WIDE = 2 * T + GAP;
  const KEY = `font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:${DIM};`;
  const CSS = {
    root: `position:fixed;inset:0;z-index:18;display:none;background:rgba(8,9,11,0.74);color:${TEXT};font:11px/16px ${FONT};text-shadow:${SHADOW};user-select:none;-webkit-user-select:none;`,
    tabs: "position:absolute;top:60px;left:50%;transform:translateX(-50%);display:flex;gap:18px;",
    tab: `${KEY}height:22px;display:flex;align-items:center;border-bottom:1px solid transparent;cursor:pointer;`,
    col: "position:absolute;top:96px;bottom:44px;overflow:auto;",
    head: `${KEY}height:22px;display:flex;align-items:center;border-bottom:1px solid ${RULE};margin:10px 0 6px;`,
    tile: `position:relative;box-sizing:border-box;width:${T}px;height:${T}px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.03);flex:none;`,
    hint: `position:absolute;bottom:14px;left:0;right:0;text-align:center;color:${DIM};`,
  };
  // the suits' colours, a worn piece's tile (no voxels of its own here)
  // (things with no picture: a flat swatch of their colour)
  const SWATCH = { quiver: "#7a5a36", pack: "#6b5a44", rucksack: "#4f4232", parcel: "#a08a60", severed: "#7a2f2a" };
  // (loot: a carried part, by the server's names for it, gear::remains_name)
  const REMAINS = /^(head|torso|neck|fingers|remains|bone|brain|heart|lung|guts|stomach|liver|spleen|(left|right)-(leg|foot|arm|forearm|hand))$/;
  const swatchOf = (w) => SWATCH[w] || (REMAINS.test(w) ? SWATCH.severed : undefined);
  const SUIT_RGB = ["#8a8a8a", "#b39a72", "#9aa0a6", "#c4c9d1", "#8d939c", "#9c7a4e", "#6f7d6a"];
  // the worn tiles as a body seen from the front (its right on your left):
  // [piece, column, row, columns spanned]
  const BODY_GRID = [[0, 2, 1, 2], [1, 2, 2, 2], [5, 1, 3, 1], [2, 2, 3, 2], [4, 4, 3, 1], [7, 1, 4, 1], [3, 2, 4, 2], [6, 4, 4, 1],
    [9, 1, 5, 1], [11, 2, 5, 1], [10, 3, 5, 1], [8, 4, 5, 1], [13, 2, 6, 1], [12, 3, 6, 1], [15, 2, 7, 1], [14, 3, 7, 1]];
  const SHORT = ["head", "neck", "chest", "hips", "l arm", "r arm", "l fore", "r fore", "l hand", "r hand", "l thigh", "r thigh", "l shin", "r shin", "l foot", "r foot"];
  const el = (tag, css, text) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text !== undefined) e.textContent = text; return e; };

  // (the sound pass, slice 6) the interface layer's sound `n` (Sound.ui),
  // when the page has the sound code; nothing in a test
  const uiSound = (n) => { try { if (typeof window !== "undefined" && window.Sound && window.Sound.ui) window.Sound.ui(n); } catch { /* (never stops the page) */ } };
  function mount(s, handlers) {
    const root = el("div", CSS.root);
    const tabs = el("div", CSS.tabs);
    const tabBody = el("div", CSS.tab, "Body"), tabFight = el("div", CSS.tab, "Last fight"), tabWords = el("div", CSS.tab, "Words");
    tabs.append(tabBody, tabFight, tabWords);
    const left = el("div", CSS.col + "left:28px;width:20%;");
    const mid = el("div", CSS.col + "left:22%;width:30%;display:flex;flex-direction:column;align-items:center;overflow:visible;");
    const right = el("div", CSS.col + "left:54%;right:28px;display:flex;gap:32px;align-items:flex-start;");
    const canvas = el("canvas");
    canvas.style.cssText = "display:block;flex:none;cursor:crosshair;image-rendering:pixelated;";
    const tip = el("div", `min-height:22px;margin-top:6px;text-align:center;color:${GOLD};`);
    const feet = el("div", "width:100%;margin-top:4px;");
    const msg = el("div", `min-height:22px;margin-top:6px;text-align:center;color:${RED};`);
    mid.append(canvas, tip, feet, msg);
    const fight = el("div", CSS.col + "left:6%;right:6%;display:none;");
    const words = el("div", CSS.col + "left:6%;right:6%;display:none;"); // (the Tower's old words, words.js)
    const hint = el("div", CSS.hint);
    const ghost = el("div", `position:fixed;pointer-events:none;z-index:20;display:none;transform:translate(-50%,-50%) rotate(-4deg);opacity:0.92;filter:drop-shadow(0 6px 10px rgba(0,0,0,0.6));`);
    root.append(tabs, left, mid, right, fight, words, hint, ghost);
    document.body.appendChild(root);
    s.dom = { root, tabBody, tabFight, tabWords, left, mid, right, canvas, tip, feet, msg, fight, words, hint, ghost };
    s.handlers = handlers || {};
    tabBody.addEventListener("click", () => { s.page = "body"; s.bodyKey = null; uiSound("click"); draw(s, s.view, performance.now()); });
    tabFight.addEventListener("click", () => { s.page = "fight"; s.drawnKey = null; uiSound("click"); draw(s, s.view, performance.now()); });
    tabWords.addEventListener("click", () => { s.page = "words"; s.drawnKey = null; uiSound("click"); draw(s, s.view, performance.now()); });
    // the doll: a mark held (wrap, pull), else a drag turns it
    let turning = null;
    canvas.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const m = markAt(s, e);
      if (m) {
        s.hold = m.kind === "wound" ? { kind: "wrap", seq: m.seq, words: m.words } : { kind: "pull", arrow: m.arrow, words: m.words };
        if (!m.can) s.msg = m.kind === "wound" ? (s.view && !(s.view.belt || []).length ? "You have no roll left." : "No working hand reaches it.") : "No working hand reaches it.";
        return;
      }
      turning = { x: e.clientX, yaw: s.yaw };
    });
    canvas.addEventListener("mousemove", (e) => {
      if (s.drag) return;
      if (turning) { s.yaw = turning.yaw + (e.clientX - turning.x) * 0.012; s.drawnKey = null; draw(s, s.view, performance.now()); return; }
      const m = markAt(s, e);
      if (s.hold && (!m || (s.hold.kind === "wrap" ? m.seq !== s.hold.seq : m.arrow !== s.hold.arrow))) s.hold = null;
      s.dom.tip.textContent = m ? cap(m.words) : partAt(s, e);
    });
    canvas.addEventListener("mouseleave", () => { s.hold = null; turning = null; });
    // a drag: the tile follows the cursor; what it is over lights gold if
    // it may go there, red if not (Doll.act asked as the drop would)
    const over = (e) => {
      const t = document.elementFromPoint(e.clientX, e.clientY);
      if (t === canvas) return { el: canvas, to: { kind: "doll" } };
      const d = t && t.closest ? t.closest("[data-drop]") : null;
      return d ? { el: d, to: JSON.parse(d.dataset.drop) } : null;
    };
    const light = (target) => {
      if (s.lit && s.lit !== (target && target.el)) { s.lit.style.outline = ""; s.lit = null; }
      if (!target || !s.drag) return;
      const r = s.view ? act(s.drag.from, target.to, s.view) : null;
      target.el.style.outline = r && r.lines ? `2px solid ${GOLD}` : `1px solid ${RED}`;
      target.el.style.outlineOffset = "-1px";
      s.lit = target.el;
    };
    window.addEventListener("mousemove", (e) => {
      if (!s.drag) return;
      const g = s.dom.ghost;
      g.style.display = "block";
      g.style.left = `${e.clientX}px`;
      g.style.top = `${e.clientY}px`;
      light(over(e));
    });
    window.addEventListener("mouseup", (e) => {
      turning = null;
      s.hold = null;
      if (!s.drag) return;
      const from = s.drag.from, src = s.drag.el;
      s.drag = null;
      s.dom.ghost.style.display = "none";
      if (src) src.style.opacity = "";
      light(null);
      if (!s.open) return;
      const target = over(e);
      if (target && s.handlers.onDrop) s.handlers.onDrop(from, target.to);
      else uiSound("place"); // (let go nowhere: it goes back)
    });
    window.addEventListener("resize", () => { s.drawnKey = null; s.bodyKey = null; });
  }
  const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : "");

  // the mark under the mouse event `e`, or null
  function markAt(s, e) {
    const r = s.dom.canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null;
    for (const m of s.screenMarks || []) {
      const d = Math.hypot(m.sx - x, m.sy - y);
      if (d <= Math.max(9, s.px * 2.2) && (!best || d < best.d)) best = { ...m, d };
    }
    return best;
  }
  // the words on the part under the mouse, or ""
  function partAt(s, e) {
    if (!s.grid || !s.view) return "";
    const r = s.dom.canvas.getBoundingClientRect(), gx = Math.floor((e.clientX - r.left) / s.px), gy = Math.floor((e.clientY - r.top) / s.px);
    const part = s.grid.get(`${gx},${gy}`);
    if (part === undefined) return "";
    const words = partWords(part, s.view);
    return words.length ? `${cap(PARTS[part])}: ${words.join("; ")}` : cap(PARTS[part]);
  }

  // An item's picture on a canvas w × h: its own voxels side on, in full
  // colour (bar.js's Bar.picture; the HUD's are white), whole pixels a voxel
  function paintItem(canvas, cells, w, h) {
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    const g = canvas.getContext("2d");
    g.clearRect(0, 0, canvas.width, canvas.height);
    const p = window.Bar && cells && cells.length ? window.Bar.picture(cells) : null;
    if (!p || !p.px.length) return false;
    const sz = Math.max(1, Math.min(Math.round(4 * dpr), Math.floor(Math.min(canvas.width / p.w, canvas.height / p.h))));
    const ox = Math.round((canvas.width - p.w * sz) / 2), oy = Math.round((canvas.height - p.h * sz) / 2);
    g.fillStyle = "rgba(0,0,0,0.4)";
    for (const q of p.px) g.fillRect(ox + q.u * sz + Math.max(1, sz >> 1), oy + (p.h - 1 - q.v) * sz + Math.max(1, sz >> 1), sz, sz);
    for (const q of p.px) {
      // a little lifted, so dark iron reads on the dark screen
      const c = q.rgb.map((x) => Math.min(255, Math.round(x * 1.12 + 18)));
      g.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
      g.fillRect(ox + q.u * sz, oy + (p.h - 1 - q.v) * sz, sz, sz);
    }
    return true;
  }
  // A tile: `label` (a key above it, or none), `thing` ({ name, cells,
  // swatch, wide, note }) or null for an empty place, where a drop lands
  // (`drop`) and what a drag from it takes (`from`).
  function tile(s, label, thing, drop, from, o = {}) {
    const w = o.w || (thing && thing.wide ? WIDE : T);
    const box = el("div", CSS.tile + `width:${w}px;${o.css || ""}`);
    if (drop) box.dataset.drop = JSON.stringify(drop);
    if (label) box.append(el("div", `${KEY}position:absolute;left:4px;top:3px;font-size:9px;line-height:10px;pointer-events:none;`, label));
    if (thing) {
      box.style.borderColor = "rgba(255,255,255,0.3)";
      box.style.background = "rgba(255,255,255,0.07)";
      const c = el("canvas", "position:absolute;left:3px;right:3px;top:10px;bottom:12px;pointer-events:none;image-rendering:pixelated;");
      box.append(c);
      const drawn = paintItem(c, thing.cells, w - 6, T - 22);
      if (!drawn) {
        c.remove();
        box.append(el("div", `position:absolute;left:8px;right:8px;top:14px;bottom:16px;pointer-events:none;background:${thing.swatch || "rgba(236,233,225,0.22)"};${thing.swatch ? "" : "border-radius:50%;"}`));
      }
      box.append(el("div", `position:absolute;left:3px;right:3px;bottom:1px;font-size:9px;line-height:11px;color:${TEXT};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center;pointer-events:none;`, thing.name));
      if (thing.count) box.append(el("div", `position:absolute;right:3px;top:2px;font-size:10px;line-height:10px;color:${GOLD};pointer-events:none;`, thing.count));
      if (thing.note) box.append(el("div", `position:absolute;right:3px;top:2px;font-size:9px;line-height:10px;color:${RED};pointer-events:none;`, thing.note));
      if (from) {
        box.style.cursor = "grab";
        box.addEventListener("mousedown", (e) => {
          e.preventDefault();
          if (e.button !== 0) return;
          s.drag = { from, el: box };
          box.style.opacity = "0.35";
          const g = s.dom.ghost;
          g.textContent = "";
          const copy = tile(s, null, thing, null, null, { w });
          copy.style.background = "rgba(20,21,24,0.92)";
          copy.style.borderColor = GOLD;
          g.append(copy);
          g.style.left = `${e.clientX}px`; g.style.top = `${e.clientY}px`; g.style.display = "block";
          uiSound("pick");
        });
        box.addEventListener("mouseenter", () => { if (!s.drag) s.dom.tip.textContent = cap(thing.long || thing.name); });
      }
    } else if (o.empty) box.append(el("div", `position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:${FAINT};font-size:9px;text-align:center;padding:0 4px;pointer-events:none;`, o.empty));
    return box;
  }
  const head = (text) => el("div", CSS.head, text);
  const rowOf = (...kids) => { const r = el("div", `display:flex;flex-wrap:wrap;gap:${GAP}px;`); r.append(...kids); return r; };

  function drawBody(s, view, now) {
    const g = gear(view);
    const hurts = [];
    for (let p = 0; p < 16; p++) { const w = partWords(p, view); if (w.length) hurts.push(`${cap(PARTS[p])}: ${w.join("; ")}.`); }
    // (creatures 1a: a woman's words start with what she is)
    const words = [(view.form === 1 ? ["a woman"] : []).concat(build(view.figures)), state(view.snap, view)];
    // (the words and tiles are made anew only when they change, and never
    // under a drag: a drag or a hover begun on them is kept)
    const key = JSON.stringify([g, words, hurts, view.busy || null, s.msg || null, view.wornPack, view.wornQuiver, view.packKind || null, view.load || null]);
    if (key !== s.bodyKey && !s.drag) {
      s.bodyKey = key;
      drawLists(s, view, g, words, hurts);
    }
    drawDoll(s, view, now);
  }

  function drawLists(s, view, g, words, hurts) {
    const d = s.dom, pic = (item, weapon) => (s.handlers.pictureOf ? s.handlers.pictureOf(item, weapon) : null) || [];
    const thingOf = (r, wide = true) => {
      if (!r || !r.weapon) return null;
      // (Ed 2026-12-21: armour taken up is carried as the piece it is, "mail
      // helmet", in its suit's colour, not a bare "mail")
      const suit = SUITS.indexOf(r.weapon);
      if (suit > 0 && view.shed && view.shed.has(r.item)) {
        const piece = view.shed.get(r.item);
        return { name: pieceWord(piece, suit).replace(/ (left|right) /, " "), long: pieceWord(piece, suit), cells: pic(r.item, null), wide, swatch: SUIT_RGB[suit] || SUIT_RGB[0] };
      }
      const name = r.weapon === ROLL ? "bandage" : weaponWord(r.weapon);
      return { name, cells: r.weapon === ROLL ? [] : pic(r.item, r.weapon), wide, swatch: swatchOf(r.weapon) };
    };
    // left: you, in words
    d.left.textContent = "";
    d.left.append(head("You"), el("div", "", cap(words[0].join(", ")) + "."));
    d.left.append(head("Now"), el("div", "", cap(words[1].join(", ")) + "."));
    d.left.append(head("Where it hurts"));
    if (!hurts.length) d.left.append(el("div", `color:${DIM};`, "Nowhere."));
    for (const h of hurts) d.left.append(el("div", "margin:2px 0;", h));
    if (view.busy) d.left.append(head("Doing"), el("div", `color:${GOLD};`, view.busy));

    // right, first column: what you wear, laid out as the body
    d.right.textContent = "";
    const worn = el("div", "flex:none;");
    worn.append(head("Worn"));
    const grid = el("div", `display:grid;grid-template-columns:repeat(4,${T}px);grid-auto-rows:${T}px;gap:${GAP}px;`);
    for (const [piece, col, row, span] of BODY_GRID) {
      const a = g.armour.find((x) => x.piece === piece);
      const t = a ? { name: pieceWord(a.piece, a.suit).replace(/ (left|right) /, " "), long: pieceWord(a.piece, a.suit), cells: a.item !== undefined ? pic(a.item, null) : [], swatch: SUIT_RGB[a.suit] || SUIT_RGB[0] } : null;
      const box = tile(s, SHORT[piece], t, { kind: "doll" }, a ? { kind: "worn", piece } : null, { w: span * T + (span - 1) * GAP });
      box.style.gridColumn = `${col} / span ${span}`;
      box.style.gridRow = `${row}`;
      grid.append(box);
    }
    worn.append(grid);
    worn.append(el("div", `color:${FAINT};margin-top:8px;max-width:${4 * T + 3 * GAP}px;`, "Drop a piece from your feet on the body to put it on."));

    // second column: what you carry, by where it hangs
    const carry = el("div", "flex:1 1 auto;min-width:0;");
    carry.append(head("Hands"));
    carry.append(rowOf(...g.hands.map((h) => {
      const t = h.item ? { ...thingOf(h), note: h.both ? "both" : null } : null;
      const box = tile(s, h.hand === 0 ? "left" : "right", t, { kind: "hand", hand: h.hand }, h.item ? { kind: "hand", hand: h.hand } : null, { w: WIDE, empty: h.works ? "empty" : "won't close" });
      return box;
    })));
    carry.append(head("On you"));
    const hungTiles = [tile(s, "hip", thingOf(g.sheath), { kind: "sheath" }, g.sheath ? { kind: "sheath" } : null, { w: WIDE, empty: "—" })];
    if (g.back) hungTiles.push(tile(s, "back", thingOf(g.back), { kind: "sheath" }, { kind: "back" }, { w: WIDE }));
    hungTiles.push(tile(s, "right hip", thingOf(g.hung[0]), { kind: "hung", spot: 0 }, g.hung[0] ? { kind: "hung", spot: 0 } : null, { w: WIDE, empty: "—" }));
    hungTiles.push(tile(s, "back strap", thingOf(g.hung[1]), { kind: "hung", spot: 1 }, g.hung[1] ? { kind: "hung", spot: 1 } : null, { w: WIDE, empty: "—" }));
    carry.append(rowOf(...hungTiles));
    carry.append(head("Belt"));
    // (loot: Ed 2026-12-21, rolls and grenades taken up join what is worn,
    // the waist's loops and the bandolier past the belt's own: alike
    // things in one tile with their count; the pouches still free after)
    const POUCHES = 5;
    const kinds = new Map();
    for (const r of g.belt) kinds.set(r.weapon, (kinds.get(r.weapon) || []).concat(r));
    const belt = [];
    for (const list of kinds.values()) {
      const r = list[0];
      belt.push(tile(s, null, { ...thingOf(r, false), count: list.length > 1 ? `×${list.length}` : null }, { kind: "belt" }, { kind: "belt", slot: r.slot }));
    }
    const pouchesFree = POUCHES - g.belt.filter((r) => r.slot < POUCHES).length;
    for (let k = 0; k < pouchesFree; k++) belt.push(tile(s, null, null, { kind: "belt" }, null, { empty: "pouch" }));
    carry.append(rowOf(...belt));
    // (inventory, slices 2-3: the quiver and the pack, worn; what is in it)
    carry.append(head("Quiver and pack"));
    const count = g.quiver <= 0 ? "empty" : g.quiver === 1 ? "1 arrow" : `${g.quiver} arrows`;
    const qp = [];
    if (view.wornQuiver) qp.push(tile(s, "quiver", { name: count, long: `quiver, ${count}`, cells: [], swatch: "#7a5a36" }, { kind: "hung", spot: 2 }, { kind: "hung", spot: 2 }));
    else qp.push(tile(s, "quiver", null, null, null, { empty: g.quiver > 0 ? `${count}, with the bow` : "none worn" }));
    const kind = view.packKind || "pack";
    if (view.wornPack) qp.push(tile(s, "pack", { name: weaponWord(kind), long: `${weaponWord(kind)}, ${packSlots(kind)} more slots`, cells: pic(null, kind), swatch: SWATCH.pack }, { kind: "pack" }, { kind: "hung", spot: PACK_SPOT }));
    else qp.push(tile(s, "pack", null, null, null, { empty: "none worn" }));
    carry.append(rowOf(...qp));
    // (inventory, the carried slots: Ed 2026-12-19, "a space for true
    // freeform inventory... without a pack... maybe 8 slots. adding a pack
    // should double or triple the space") your own slots, then the pack's
    const room = POCKETS + (view.wornPack ? packSlots(kind) : 0), used = g.carried.length + (view.wornPack ? g.pack.length : 0);
    const ih = head(`Inventory`);
    ih.append(el("span", `margin-left:auto;color:${used >= room ? RED : DIM};letter-spacing:0;text-transform:none;`, `${used} of ${room}${view.load ? ` · ${view.load}` : ""}`));
    carry.append(ih);
    const own = [];
    for (let n = 0; n < POCKETS; n++) {
      const r = g.carried.find((x) => x.n === n);
      own.push(tile(s, null, r ? thingOf(r, false) : null, { kind: "carry" }, r ? { kind: "carry", n } : null, { empty: "" }));
    }
    carry.append(rowOf(...own));
    if (view.wornPack) {
      carry.append(el("div", `${KEY}font-size:9px;margin:8px 0 4px;`, `in the ${weaponWord(kind)}`));
      const inside = [];
      for (let n = 0; n < packSlots(kind); n++) {
        const r = g.pack.find((x) => x.n === n);
        inside.push(tile(s, null, r ? thingOf(r, false) : null, { kind: "pack" }, r ? { kind: "pack", n } : null, { empty: "", css: "border-style:dashed;" }));
      }
      carry.append(rowOf(...inside));
    } else carry.append(el("div", `color:${FAINT};margin-top:6px;`, "A pack adds slots: the outfitter on Hall Square sells them."));
    d.right.append(worn, carry);

    // under the doll: at your feet
    d.feet.textContent = "";
    d.feet.append(head("At your feet"));
    const feet = g.feet.map((f) => {
      const t = f.weapon ? { name: weaponWord(f.weapon), cells: pic(null, f.weapon), wide: true } : f.quiver ? { name: "quiver", cells: pic(null, "quiver"), swatch: SWATCH.quiver } : f.pack ? { name: weaponWord(f.pack === true ? "pack" : f.pack), cells: pic(null, f.pack === true ? "pack" : f.pack), swatch: SWATCH.pack } : f.stash ? { name: f.stash === ROLL ? "bandage" : f.stash === "severed" ? "severed part" : weaponWord(f.stash), cells: f.stash === "severed" ? [] : pic(null, f.stash), swatch: swatchOf(f.stash) } : { name: pieceWord(f.piece, f.suit), swatch: SUIT_RGB[f.suit] || SUIT_RGB[0] };
      return tile(s, null, t, { kind: "away" }, { kind: "feet", id: f.id, quiver: !!f.quiver, pack: !!f.pack, ...(f.weapon ? { weapon: f.weapon } : {}), ...(f.stash ? { stash: f.stash } : {}), ...(f.piece !== undefined ? { piece: f.piece } : {}) });
    });
    feet.push(tile(s, null, null, { kind: "away" }, null, { w: g.feet.length ? T : 3 * T + 2 * GAP, empty: g.feet.length ? "drop" : "drop things here" }));
    const fr = rowOf(...feet);
    fr.style.justifyContent = "center";
    d.feet.append(fr);
    d.msg.textContent = s.msg || "";
  }

  function drawDoll(s, view, now) {
    const d = s.dom, origins = view.origins;
    if (!view.set || !origins) return;
    const key = `${view.setKey}:${s.yaw.toFixed(3)}:${window.innerWidth}x${window.innerHeight}`;
    if (key !== s.drawnKey || !s.proj) {
      s.proj = project(view.set, origins, s.yaw, view.look, view.shell);
      s.drawnKey = key;
    }
    const p = s.proj;
    if (!p.cells.length) return;
    const tall = p.hi[1] - p.lo[1] + 1, wide = p.hi[0] - p.lo[0] + 1;
    const px = Math.max(1, Math.floor(Math.min((window.innerHeight - 330) / (tall + 2), (window.innerWidth * 0.28) / (wide + 2))));
    s.px = px;
    const W = (wide + 2) * px, H = (tall + 2) * px;
    const c = d.canvas;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = `${W}px`; c.style.height = `${H}px`; }
    const g = c.getContext("2d");
    g.clearRect(0, 0, W, H);
    const warm = hurt(view);
    const chilled = view.cold ? Math.min(0.75, 0.3 * view.cold.shiver + 0.45 * view.cold.tired) + (view.cold.shiver > 0 ? 0.12 : 0) : 0;
    const grid = new Map();
    const sx = (x) => Math.round((x - p.lo[0] + 1) * px), sy = (y) => Math.round((p.hi[1] - y + 1) * px);
    for (const q of p.cells) {
      let rgb = q.rgb;
      const w = warm.get(q.part) || 0;
      // where it hurts: warm; what won't work: grey
      if (Number.isInteger(view.parts) && !((view.parts >> q.part) & 1)) {
        const m = (rgb[0] + rgb[1] + rgb[2]) / 3;
        rgb = [m * 0.7 + 30, m * 0.7 + 30, m * 0.7 + 34];
      } else if (w > 0) {
        const pulse = 0.85 + 0.15 * Math.sin(now / 300);
        rgb = [rgb[0] + (230 - rgb[0]) * w * 0.55 * pulse, rgb[1] + (90 - rgb[1]) * w * 0.45, rgb[2] + (40 - rgb[2]) * w * 0.45];
      } else if (chilled > 0 && COLD_PARTS.has(q.part)) {
        // (weather, slice 6) chilled hands and feet: a cold blue
        rgb = [rgb[0] + (110 - rgb[0]) * chilled, rgb[1] + (150 - rgb[1]) * chilled, rgb[2] + (220 - rgb[2]) * chilled];
      }
      g.fillStyle = `rgb(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0})`;
      const X = sx(q.x) - (px >> 1), Y = sy(q.y);
      g.fillRect(X, Y, px, px);
      grid.set(`${Math.floor((X + px / 2) / px)},${Math.floor((Y + px / 2) / px)}`, q.part);
    }
    s.grid = grid;
    // the marks: wounds (a pumping one pulses; a wrapped one shows its band)
    // and arrows; seen through the body when on its far side (dimmer)
    s.screenMarks = [];
    for (const m of marks(view, origins)) {
      const t = turn(m.at, s.yaw), X = sx(t[0]), Y = sy(t[1]) + px / 2, behind = t[2] < 0;
      s.screenMarks.push({ ...m, sx: X, sy: Y });
      g.globalAlpha = behind ? 0.45 : 1;
      if (m.kind === "wound") {
        const r = Math.max(3, px * (m.pumps ? 1.3 + 0.5 * Math.sin(now / 160) : 1.1));
        g.beginPath(); g.arc(X, Y, r, 0, 2 * Math.PI);
        g.fillStyle = m.bleeds ? "#c0201c" : "#6a2a22"; g.fill();
        if (m.wrapped) { g.lineWidth = Math.max(2, px * 0.6); g.strokeStyle = "#ece2c8"; g.stroke(); }
        if (s.hold && s.hold.kind === "wrap" && s.hold.seq === m.seq) { g.lineWidth = 2; g.strokeStyle = "#f0d9a0"; g.beginPath(); g.arc(X, Y, r + 4, 0, 2 * Math.PI); g.stroke(); }
      } else {
        const dir = m.dir ? turn(m.dir.map((v) => v / 1000), s.yaw) : [0, 0, 1];
        const len = px * 9;
        g.lineWidth = Math.max(2, px * 0.5); g.strokeStyle = "#8a6a3a";
        g.beginPath(); g.moveTo(X, Y); g.lineTo(X - dir[0] * len, Y + dir[1] * len); g.stroke();
        g.fillStyle = "#cfd3da"; g.fillRect(X - 2, Y - 2, 4, 4);
        if (s.hold && s.hold.kind === "pull" && s.hold.arrow === m.arrow) { g.lineWidth = 2; g.strokeStyle = "#f0d9a0"; g.beginPath(); g.arc(X, Y, 8, 0, 2 * Math.PI); g.stroke(); }
      }
      g.globalAlpha = 1;
    }
  }

  function drawFight(s, view) {
    const d = s.dom;
    const rep = view.lastFight;
    const key = JSON.stringify(rep && rep.columns ? rep.columns : null);
    if (key === s.fightKey) return;
    s.fightKey = key;
    d.fight.textContent = "";
    if (!rep || !rep.columns || !rep.columns.length) { d.fight.append(el("div", "opacity:0.6;text-align:center;margin-top:40px;", "No fight has ended yet.")); return; }
    const row = el("div", "display:flex;gap:40px;justify-content:center;");
    for (const col of rep.columns) {
      const c = el("div", "flex:1 1 0;max-width:520px;");
      c.append(el("div", CSS.head, col.title || ""));
      for (const line of col.lines || []) c.append(el("div", "margin:3px 0;", typeof line === "string" ? line : line.text || ""));
      if (col.killed) c.append(el("div", "margin-top:8px;color:#e9a38f;", col.killed));
      row.append(c);
    }
    d.fight.append(row);
  }

  function draw(s, view, now) {
    const d = s.dom;
    if (!d || !s.open || !view) return;
    s.view = view;
    // (the words' page: only where the view has the old words, in the Tower)
    if (s.page === "words" && !view.words) s.page = "body";
    const body = s.page === "body";
    d.tabWords.style.display = view.words ? "flex" : "none";
    for (const [page, tab] of [["body", d.tabBody], ["fight", d.tabFight], ["words", d.tabWords]]) {
      tab.style.borderBottomColor = s.page === page ? GOLD : "transparent";
      tab.style.color = s.page === page ? TEXT : DIM;
    }
    d.left.style.display = body ? "" : "none";
    d.right.style.display = body ? "flex" : "none";
    d.mid.style.display = body ? "flex" : "none";
    d.fight.style.display = s.page === "fight" ? "block" : "none";
    d.words.style.display = s.page === "words" ? "block" : "none";
    d.hint.textContent = body
      ? "drag a thing to where it should go: gold, it can go there · hold the mouse on a wound to wrap it, on an arrow to pull it · drag the body to turn it · TAB or Esc closes"
      : s.page === "words" ? "click a blank to pencil in what you think it means · TAB or Esc closes" : "TAB or Esc closes";
    if (body) drawBody(s, view, now); else if (s.page === "words") WordsPage.draw(d.words, view.words); else drawFight(s, view);
  }

  function setOpen(s, open) {
    s.open = !!open;
    s.bodyKey = null;
    s.fightKey = null;
    s.hold = null;
    s.drag = null;
    if (!open) s.msg = null;
    if (!s.dom) return;
    s.dom.root.style.display = s.open ? "block" : "none";
    s.dom.ghost.style.display = "none";
    if (s.lit) { s.lit.style.outline = ""; s.lit = null; }
    if (s.open && document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
  }

  return { ...api, mount, draw, setOpen };
})();
