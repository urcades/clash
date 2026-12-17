// The readout (the readout and bodies, slice 4): two logs and the
// after-fight report, in plain words; no numbers, no bars.
//
// Your log says what you felt; the clone's log says only what you could
// see or hear happen to it, never its insides. Both are made the same way:
// each frame a body's state as the page shows it is taken (`snap`), told
// against the last (`changes`: events), and the events are put in words
// (`felt` for you, `seen` for the clone, `heard` for what you only heard of
// it). A blow is told from the strike's reply (`blow`). Lines that say the
// same thing within `log.join_ms` are joined ("Two cuts to your left
// forearm."); a log shows its last `log.lines` lines, each fading after
// `log.fade_s`.
//
// The report (`report`) is the server's `report` frame (both fighters'
// harms in their life and their deaths, `harms::report`) put in words, two
// columns, yours first: each harm in order, what it did, and what killed.
// The fight is over, so the clone's insides are told there.
//
//   Readout.knobs() → { fade_s, lines, join_ms, show_s }; knob(k, key, value)
//   Readout.create() → a log; push(log, line, now, k); shown(log, now, k)
//   Readout.snap(o) → a body's state; changes(prev, next) → events
//   Readout.blow(o) → the event of a blow that reached a body's parts
//   Readout.felt(ev) / seen(ev, form) / heard(ev, behind, form) → a line
//     or null (creatures 1a: `form` 1, a woman, is "she" and "her")
//   Readout.report(msg, names, forms, kinds) → { columns: [{ title, lines, killed }] }
//     (creatures 1b: `kinds` { body → Creature.row }: an orc's column is
//     named so, and its skin told as a hide)
//   Readout.seen({ kind: "met", a }) → the line when you first see a new
//     opponent (creatures 1b: "You face an orc."; 5: every kind)
//   (creatures 5, design 11) seen(ev, form, kind), heard(ev, behind, form,
//     kind): `kind` (Creature.row, optional) words the clone's log by its
//     kind: an undead's blood oozes dark and it keeps coming, a skeleton's
//     bone splinters and falls away and its skull flies off, an
//     automaton's oil spurts, its joints lock and it slows, bone clatters
//     and metal rings; not told (or a man's, a woman's, an orc's): a man's
//     words. The report's tissue words come from the kind's slot names
//     (Creature.row's `words`: "into the core", "opened an oil line") and
//     its end from its `ended` ("The light behind its ribs went out.").
//
// A line is { key, one, many } (`many(n)` the words for n of it, or null:
// never joined). Parts are the server's anatomy order.
window.Readout = (() => {
  const PARTS = ["head", "neck", "chest", "hips", "left upper arm", "left forearm", "left hand", "left fingers", "right upper arm", "right forearm", "right hand", "right fingers", "left leg", "left foot", "right leg", "right foot"];
  const SIDE = [null, null, null, null, "left", "left", "left", "left", "right", "right", "right", "right", "left", "left", "right", "right"];
  const HEAD = 0, NECK = 1, TORSO = 2, HIPS = 3;
  // caps bits (the server's caps.rs)
  const GRASP_LEFT = 0, GRASP_RIGHT = 1, STAND_LEFT = 2, STAND_RIGHT = 3, CONSCIOUS = 4, ALIVE = 5, EYE_LEFT = 6, EYE_RIGHT = 7;
  // the tissues' bits in a harm's `reached` (the server's Tissue order)
  const T = { skin: 0, fat: 1, muscle: 2, bone: 3, nerve: 4, brain: 5, heart: 6, lung: 7, gut: 8, armor: 9, eyeLeft: 10, eyeRight: 11, artery: 12, stomach: 13, intestine: 14, liver: 15, spleen: 16, tendon: 17, sense: 18 };
  const SPURT = 1, SPRAY = 2; // wound classes (wounds.rs)
  // postures (Down's)
  const STANDING = 0, KNEELING = 1, DRAGGING = 3, LIMP = 4, DOWN = 5, ROLLING = 6, CRAWLING = 7, RISING = 8;
  const NAMES = { broadsword: "sword", "morning-star": "morning star", gloves: "fists", fist: "fist", "oil-pot": "oil pot" };
  const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

  const knobs = () => ({ fade_s: 8, lines: 6, join_ms: 1000, show_s: 15 });
  // A `log.*` or `report.*` tuning value (thousandths) into `k`; whether it was one.
  function knob(k, key, value) {
    const v = Number(value) / 1000;
    if (!Number.isFinite(v)) return false;
    if (key === "log.fade_s") k.fade_s = Math.max(1, v);
    else if (key === "log.lines") k.lines = Math.max(1, Math.round(v));
    else if (key === "log.join_ms") k.join_ms = Math.max(0, v);
    else if (key === "report.show_s") k.show_s = Math.max(1, v);
    else return false;
    return true;
  }

  const part = (p) => PARTS[p] || "body";
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  const count = (n) => (n < COUNT.length ? COUNT[n] : "many");
  const weaponWord = (id) => (!id || id === "-" ? null : Object.hasOwn(NAMES, id) ? NAMES[id] : id.replace(/-/g, " "));
  // a leg's thigh or shin, else the part
  const segmentWord = (p, segment) => (p === 12 || p === 14 ? `${SIDE[p]} ${segment === 1 ? "shin" : "thigh"}` : part(p));
  // the limb a part belongs to, for what hangs wrong
  const limbWord = (p) => (p >= 4 && p <= 11 ? `${SIDE[p]} arm` : p >= 12 ? `${SIDE[p]} leg` : part(p));
  // what a cut through a part frees (the stump's part): the words for it
  function offWord(p) {
    if (p === NECK || p === HEAD) return "head";
    if (p === 4 || p === 8) return `${SIDE[p]} arm`;
    if (p === 5 || p === 9) return `${SIDE[p]} forearm`;
    if (p === 12 || p === 14) return `${SIDE[p]} leg`;
    return part(p);
  }

  // ---- the log ----

  const create = () => ({ lines: [] });
  // Puts `line` in `log` at `now` (ms): joined to the last line of the same
  // key within `k.join_ms`, else a new line.
  function push(log, line, now, k = knobs()) {
    if (!line) return log;
    const last = log.lines[log.lines.length - 1];
    if (last && line.many && last.key === line.key && now - last.at <= k.join_ms) {
      last.n += 1;
      last.text = line.many(last.n);
      last.at = now;
      return log;
    }
    log.lines.push({ key: line.key, text: line.one, many: line.many || null, n: 1, at: now });
    while (log.lines.length > 4 * k.lines) log.lines.shift();
    return log;
  }
  // The lines to draw at `now`: the last `k.lines` not yet faded, oldest
  // first, each { text, alpha } (fading over its last second).
  function shown(log, now, k = knobs()) {
    const out = [];
    for (const l of log.lines) {
      const left = l.at + k.fade_s * 1000 - now;
      if (left > 0) out.push({ text: l.text, alpha: Math.min(1, left / 1000) });
    }
    return out.slice(-k.lines);
  }
  const clear = (log) => { log.lines.length = 0; return log; };

  // ---- a body's state, and what changed ----

  // A body's state as the page shows it: { caps (bits, or null: not known),
  // wounds ([Net's wound]), breaks ([{ part, segment, level }]), retching,
  // breathless, surge, crash, bloodPm, woozyPm, faintPm, aflame, under,
  // hands ([left, right] weapon ids or null), stowed (weapon id or null),
  // posture (Down's), eyes ([left, right]: Sight.status's "fine", "shut",
  // "lost")) }.
  function snap(o) {
    return {
      caps: Number.isInteger(o.caps) ? o.caps : null,
      wounds: (o.wounds || []).map((w) => ({ seq: w.seq, part: w.part, size: w.size | 0, cls: w.cls | 0, artery: !!w.artery, inner: !!w.inner, severed: !!w.severed, spilled: !!w.spilled, plugged: !!w.plugged, rolls: w.rolls | 0 })),
      breaks: (o.breaks || []).map((b) => ({ part: b.part, segment: b.segment | 0, level: b.level | 0 })),
      retching: !!o.retching, breathless: !!o.breathless, surge: !!o.surge, crash: !!o.crash,
      bloodPm: Number.isFinite(o.bloodPm) ? o.bloodPm : 1000, woozyPm: o.woozyPm ?? 700, faintPm: o.faintPm ?? 450,
      aflame: !!o.aflame, under: !!o.under,
      hands: [o.hands ? o.hands[0] || null : null, o.hands ? o.hands[1] || null : null], stowed: o.stowed || null,
      posture: Number.isInteger(o.posture) ? o.posture : STANDING,
      eyes: [o.eyes ? o.eyes[0] || "fine" : "fine", o.eyes ? o.eyes[1] || "fine" : "fine"],
      belted: Number.isInteger(o.belted) ? o.belted : 0, // (slice 5: the rolls on the belt: a roll put back on it is not dropped)
      carried: Array.isArray(o.carried) ? o.carried.slice() : [], // (inventory, slice 1: what hangs and is in the pouches)
    };
  }

  // The events from `prev` to `next` (each a snap; `prev` null: nothing).
  function changes(prev, next) {
    const out = [];
    if (!prev || !next) return out;
    // wounds: new ones and ones grown; bands tied; arrows out
    const before = new Map(prev.wounds.map((w) => [w.seq, w]));
    for (const w of next.wounds) {
      const was = before.get(w.seq);
      if (!was) out.push({ kind: "wound", part: w.part, size: w.size, cls: w.cls, artery: w.artery, inner: w.inner, severed: w.severed, spilled: w.spilled, plugged: w.plugged });
      else {
        if (w.size > was.size || (w.artery && !was.artery) || (w.cls > was.cls && w.cls >= SPURT)) out.push({ kind: "wound", grown: true, part: w.part, size: w.size, cls: w.cls, artery: w.artery && !was.artery, inner: w.inner, severed: w.severed && !was.severed, spilled: w.spilled && !was.spilled, plugged: false });
        else if (w.spilled && !was.spilled) out.push({ kind: "wound", grown: true, part: w.part, size: w.size, cls: w.cls, artery: false, inner: w.inner, severed: false, spilled: true, plugged: false });
        if (w.rolls > was.rolls) out.push({ kind: "wrapped", part: w.part });
        if (was.plugged && !w.plugged) out.push({ kind: "pulled", part: w.part });
      }
    }
    // bones
    for (const b of next.breaks) {
      const was = prev.breaks.find((x) => x.part === b.part && x.segment === b.segment);
      if (b.level > (was ? was.level : 0)) out.push({ kind: "break", part: b.part, segment: b.segment, level: b.level });
    }
    // what the body can do (only once both are known)
    if (prev.caps !== null && next.caps !== null) {
      const lost = prev.caps & ~next.caps, back = next.caps & ~prev.caps;
      for (const c of [GRASP_LEFT, GRASP_RIGHT, STAND_LEFT, STAND_RIGHT, EYE_LEFT, EYE_RIGHT, CONSCIOUS]) {
        if ((lost >> c) & 1 && (next.caps >> ALIVE) & 1) out.push({ kind: "lost", cap: c });
      }
      if ((back >> CONSCIOUS) & 1 && (next.caps >> ALIVE) & 1) out.push({ kind: "woke" });
      if ((lost >> ALIVE) & 1) out.push({ kind: "died" });
    }
    const flag = (name, on, off) => {
      if (next[name] && !prev[name]) out.push({ kind: on });
      else if (!next[name] && prev[name] && off) out.push({ kind: off });
    };
    flag("retching", "retch", null);
    flag("breathless", "breathless", "breathes");
    flag("surge", "surge", null);
    flag("crash", "crash", null);
    flag("aflame", "aflame", "out");
    flag("under", "under", "surfaced");
    // blood: past the woozy line, then halfway to the faint line
    const nearFaint = (s) => s.faintPm + (s.woozyPm - s.faintPm) / 2;
    if (next.bloodPm < next.woozyPm && prev.bloodPm >= prev.woozyPm) out.push({ kind: "woozy" });
    if (next.bloodPm < nearFaint(next) && prev.bloodPm >= nearFaint(prev)) out.push({ kind: "faint" });
    // the hands
    for (const h of [0, 1]) {
      const was = prev.hands[h], now = next.hands[h];
      if (was === now) continue;
      if (was && !now) {
        // (inventory, slice 1: hung or put in a pouch is put away too)
        const n = (c, w) => (c || []).filter((x) => x === w).length;
        if (next.stowed === was && prev.stowed !== was) out.push({ kind: "stow", hand: h, weapon: was });
        else if (was !== "roll" && n(next.carried, was) > n(prev.carried, was)) out.push({ kind: "stow", hand: h, weapon: was });
        else if (was === "roll" && next.belted > prev.belted) continue; // (slice 5: belted)
        else if (!next.hands.includes(was)) out.push({ kind: "drop", hand: h, weapon: was });
      } else if (now && !prev.hands.includes(now)) out.push({ kind: "take", hand: h, weapon: now, drawn: prev.stowed === now || (prev.carried || []).includes(now) });
    }
    // the eyes as they show (Sight.status: swollen shut, or lost)
    for (const k of [0, 1]) if (next.eyes[k] !== prev.eyes[k] && next.eyes[k] !== "fine") out.push({ kind: "eye", side: k === 0 ? "left" : "right", to: next.eyes[k] });
    // the posture
    if (next.posture !== prev.posture) out.push({ kind: "posture", from: prev.posture, to: next.posture });
    return out;
  }

  // A blow on a body: { target, by (the striker's id; 0 the place), weapon
  // (its id), contact ("edged", "blunt", "piercing"), parts (the target's
  // parts reached, first touched first), own (true: the player struck) }.
  const blow = (o) => ({ kind: "blow", target: o.target, by: o.by || 0, weapon: o.weapon || null, contact: o.contact || "blunt", parts: (o.parts || []).slice(), own: !!o.own });

  // ---- your words: what you felt ----

  function felt(ev) {
    switch (ev.kind) {
      case "blow": {
        const p = ev.parts[0];
        if (p === undefined) return null;
        const where = part(p);
        if (ev.contact === "edged") return { key: `cut:${p}`, one: `A cut across your ${where}.`, many: (n) => `${cap(count(n))} cuts to your ${where}.` };
        if (ev.contact === "piercing") return { key: `stab:${p}`, one: `Something stabs into your ${where}.`, many: (n) => `${cap(count(n))} stabs into your ${where}.` };
        if (p === HEAD) return { key: "blow:0", one: "A blow to the head. The world rings.", many: (n) => `${cap(count(n))} blows to the head. The world rings.` };
        return { key: `blow:${p}`, one: `A blow to your ${where}.`, many: (n) => `${cap(count(n))} blows to your ${where}.` };
      }
      case "wound": {
        const where = part(ev.part);
        if (ev.severed) return ev.part === TORSO || ev.part === HIPS ? { key: "off", one: "You are cut in two." } : { key: `off:${ev.part}`, one: `Your ${offWord(ev.part)} is cut away.` };
        if (ev.spilled) return { key: "spilled", one: "Your belly is opened. Your guts spill." };
        if (ev.artery) return { key: `pump:${ev.part}`, one: `Blood pumps from your ${where}.` };
        if (ev.plugged && !ev.grown) return { key: `arrow:${ev.part}`, one: `An arrow sinks into your ${where}.`, many: (n) => `${cap(count(n))} arrows sink into your ${where}.` };
        if (ev.cls >= SPRAY && !ev.inner) return { key: `bleed:${ev.part}`, one: "It is bleeding hard." };
        return null;
      }
      case "break":
        // (fix-ups, call 5) a rib, the skull
        if (ev.part === TORSO) return { key: "rib", one: "A rib snaps. It hurts to breathe.", many: (n) => `${cap(count(n))} ribs snap. It hurts to breathe.` };
        if (ev.part === HEAD) return ev.level >= 2 ? { key: "skull", one: "Your skull caves in." } : { key: "crack:0", one: "Something cracks in your skull." };
        return ev.level >= 2 ? { key: `snap:${ev.part}`, one: `Your ${segmentWord(ev.part, ev.segment)} snaps.` } : { key: `crack:${ev.part}`, one: `Something cracks in your ${segmentWord(ev.part, ev.segment)}.` };
      case "lost":
        if (ev.cap === GRASP_LEFT || ev.cap === GRASP_RIGHT) return { key: `grasp:${ev.cap}`, one: `Your ${ev.cap === GRASP_LEFT ? "left" : "right"} hand won't close.` };
        if (ev.cap === STAND_LEFT || ev.cap === STAND_RIGHT) return { key: `stand:${ev.cap}`, one: `Your ${ev.cap === STAND_LEFT ? "left" : "right"} leg won't bear you.` };
        if (ev.cap === EYE_LEFT || ev.cap === EYE_RIGHT) return { key: `eye:${ev.cap}`, one: `Your ${ev.cap === EYE_LEFT ? "left" : "right"} eye goes dark.` };
        if (ev.cap === CONSCIOUS) return { key: "dark", one: "Everything goes black." };
        return null;
      case "woke": return { key: "woke", one: "You come to." };
      case "died": return null;
      case "retch": return { key: "retch", one: "You double over, retching." };
      case "breathless": return { key: "breath", one: "You can't breathe." };
      case "breathes": return { key: "breathes", one: "You can breathe again." };
      case "surge": return { key: "surge", one: "A rush goes through you. The pain fades." };
      case "crash": return { key: "crash", one: "The rush is gone. Everything hurts." };
      case "aflame": return { key: "fire", one: "You are burning." };
      case "out": return { key: "out", one: "The flames are out." };
      case "under": return { key: "under", one: "Water in your throat." };
      case "surfaced": return null;
      case "woozy": return { key: "woozy", one: "You feel light-headed." };
      case "faint": return { key: "faint", one: "You feel faint." };
      case "wrapped": return { key: `wrap:${ev.part}`, one: `You wrapped your ${part(ev.part)}.` };
      case "pulled": return { key: `pull:${ev.part}`, one: `You pulled the arrow from your ${part(ev.part)}.` };
      case "drop": return { key: `drop:${ev.weapon}`, one: `You drop your ${weaponWord(ev.weapon) || "weapon"}.` };
      case "stow": case "take": return null; // (your own hands: you know)
      case "posture": {
        const { from, to } = ev;
        if (to === LIMP && from !== LIMP) return { key: "down", one: "You go down." };
        if (to === STANDING && from === RISING) return { key: "up", one: "You are on your feet." };
        if (to === KNEELING && from === RISING) return { key: "up", one: "You get up onto a knee." };
        if (to === DOWN && from === RISING) return { key: "back", one: "You are knocked back down." };
        if (to === KNEELING && from === STANDING) return { key: "knee", one: "Your legs give. You drop to a knee." };
        return null;
      }
      default: return null;
    }
  }

  // ---- the clone's words: what you saw ----

  // (creatures 1a) a line's words for a woman: "it" "she" or "her", "its"
  // "her", "itself" "herself"; the line as it is for any other body. The
  // clone's lines name it only so: "It" begins a sentence as its subject,
  // a lower-case "it" is always the object ("You hear it fall").
  function she(text) {
    return text
      .replace(/\bItself\b/g, "Herself").replace(/\bitself\b/g, "herself")
      .replace(/\bIts\b/g, "Her").replace(/\bits\b/g, "her")
      .replace(/\bIt\b/g, "She").replace(/\bit\b/g, "her");
  }
  function formed(line, form) {
    if (!line || form !== 1) return line;
    const many = line.many;
    return { ...line, one: she(line.one), many: many ? (n) => she(many(n)) : many };
  }

  function seen(ev, form = 0, kind = null) {
    const k = seenKind(ev, kind);
    if (k) return k.one === null ? null : formed(k, form);
    return formed(seenIt(ev), form);
  }
  // (creatures 5, design 11.2) the lines a kind words its own way; null:
  // a man's (seenIt). `kind` is Creature.row's.
  function seenKind(ev, kind) {
    const name = kind && kind.name;
    if (!name || name === "man" || name === "orc") return null;
    const fearless = kind.fears === false;
    if (ev.kind === "wound") {
      const where = part(ev.part);
      if (ev.severed && ev.part !== TORSO && ev.part !== HIPS) {
        const leg = ev.part === 12 || ev.part === 14 || ev.part === 13 || ev.part === 15;
        const off = name === "skeleton" ? (ev.part === NECK || ev.part === HEAD ? "Its skull flies off. It turns toward the sound." : `Its ${offWord(ev.part)} falls away.`) : `Its ${offWord(ev.part)} comes off.`;
        const on = name === "skeleton" && (ev.part === NECK || ev.part === HEAD) ? "" : leg ? " It drags itself after you." : fearless ? " It keeps coming." : "";
        return { key: `off:${ev.part}`, one: `${off}${on}` };
      }
      if (ev.severed) return { key: "off", one: fearless ? "It is cut in two. It keeps coming." : "It is cut in two." };
      if (ev.inner || ev.plugged || ev.spilled) return null;
      if (name === "skeleton") return { key: `none:${ev.part}`, one: null };
      if (ev.artery || ev.cls >= SPURT) {
        if (kind.oil) return { key: `spurt:${ev.part}`, one: `Oil spurts from its ${where}.` };
        if (kind.dark) return { key: `ooze:${ev.part}`, one: `Dark blood oozes from its ${where}.` };
      }
      return null;
    }
    if (ev.kind === "break") {
      // (fix-ups, call 5) a machine's chest or head buckles
      if ((ev.part === TORSO || ev.part === HEAD) && kind.oil) return ev.level >= 2 ? { key: `bent:${ev.part}`, one: `Its ${ev.part === TORSO ? "chest" : "head"} buckles.` } : { key: `none:${ev.part}`, one: null };
      if (ev.level >= 3 && kind.oil) return { key: `lock:${ev.part}`, one: `Its ${limbWord(ev.part)} locks.` };
      if (ev.level >= 2 && name === "skeleton") return { key: `splinter:${ev.part}`, one: `Bone splinters in its ${limbWord(ev.part)}.` };
      if (ev.level >= 2 && kind.oil) return { key: `bent:${ev.part}`, one: `Its ${limbWord(ev.part)} bends.` };
      return null;
    }
    // (an automaton below its oil's line: what can be seen of it)
    if (ev.kind === "woozy" && kind.oil) return { key: "slows", one: "It is leaking oil. It slows." };
    if (ev.kind === "faint" && kind.oil) return { key: "grinds", one: "It grinds, slower still." };
    if (ev.kind === "breathless" && kind.breathes === false) return { key: "none:breath", one: null };
    if (ev.kind === "eye" && name === "skeleton") return { key: `eye:${ev.side}`, one: `The light in its ${ev.side} socket goes out.` };
    if (ev.kind === "eye" && kind.oil) return { key: `eye:${ev.side}`, one: `Its ${ev.side} lens goes dark.` };
    return null;
  }
  function seenIt(ev) {
    switch (ev.kind) {
      // (creatures 1b) a new opponent of a kind of its own, first seen
      case "met": return ev.a ? { key: "met", one: `You face ${ev.a}.` } : null;
      case "blow": {
        const p = ev.parts[0];
        if (p === undefined) return null;
        const where = part(p), w = weaponWord(ev.weapon);
        if (!ev.own) {
          if (!ev.by) return { key: `hit:${p}`, one: `It lands hard on its ${where}.` };
          return null;
        }
        const yours = w ? `Your ${w}` : "Your blow";
        if (ev.contact === "edged") return { key: `cut:${p}`, one: `${yours} bites its ${where}.`, many: (n) => `${cap(count(n))} cuts to its ${where}.` };
        if (ev.contact === "piercing") return { key: `stab:${p}`, one: `${yours} goes into its ${where}.`, many: (n) => `${cap(count(n))} stabs into its ${where}.` };
        return { key: `blow:${p}`, one: `${yours} lands on its ${where}.`, many: (n) => `${cap(count(n))} blows land on its ${where}.` };
      }
      case "wound": {
        const where = part(ev.part);
        if (ev.severed) return ev.part === TORSO || ev.part === HIPS ? { key: "off", one: "It is cut in two." } : { key: `off:${ev.part}`, one: `Its ${offWord(ev.part)} comes off.` };
        if (ev.spilled) return { key: "spilled", one: "Its belly opens. Its guts spill." };
        if (ev.plugged && !ev.grown) return { key: `arrow:${ev.part}`, one: `An arrow sinks into its ${where}.`, many: (n) => `${cap(count(n))} arrows sink into its ${where}.` };
        if (ev.inner) return null;
        if (ev.artery || ev.cls >= SPURT) return { key: `spurt:${ev.part}`, one: `Blood spurts from its ${where}.` };
        return null;
      }
      case "eye": return ev.to === "shut" ? { key: `eye:${ev.side}`, one: `Its ${ev.side} eye swells shut.` } : ev.to === "lost" ? { key: `eye:${ev.side}`, one: `Its ${ev.side} eye is gone.` } : null;
      case "break":
        // (fix-ups, call 5) ribs are heard; a skull seen only caved in
        if (ev.part === TORSO) return { key: "ribs", one: "Its ribs crack.", many: () => "Its ribs crack." };
        if (ev.part === HEAD) return ev.level >= 2 ? { key: "skull", one: "Its skull caves in." } : null;
        return ev.level >= 2 ? { key: `hangs:${ev.part}`, one: `Its ${limbWord(ev.part)} hangs wrong.` } : null;
      case "retch": return { key: "retch", one: "It doubles over, retching." };
      case "breathless": return { key: "gasp", one: "It gasps for air." };
      case "aflame": return { key: "fire", one: "It is burning." };
      case "out": return { key: "out", one: "Its flames go out." };
      case "under": return { key: "under", one: "It goes under the water." };
      case "surfaced": return { key: "surfaced", one: "It comes up out of the water." };
      case "flinch": return { key: "flinch", one: "It flinches.", many: null };
      case "wrapped": return { key: `wrap:${ev.part}`, one: `It wraps its ${part(ev.part)}.` };
      case "pulled": return { key: `pull:${ev.part}`, one: `It pulls an arrow from its ${part(ev.part)}.` };
      case "drop": return { key: `drop:${ev.weapon}`, one: `It drops its ${weaponWord(ev.weapon) || "weapon"}.` };
      case "stow": return { key: `stow:${ev.weapon}`, one: `It puts away its ${weaponWord(ev.weapon) || "weapon"}.` };
      case "take": return { key: `take:${ev.weapon}`, one: ev.drawn ? `It draws its ${weaponWord(ev.weapon) || "weapon"}.` : `It takes up a ${weaponWord(ev.weapon) || "weapon"}.` };
      case "posture": {
        const { from, to } = ev;
        // (dead or fainted look the same until it moves)
        if (to === LIMP && from !== LIMP) return { key: "limp", one: "It falls and lies still." };
        if (from === LIMP && to === DOWN) return { key: "stirs", one: "It stirs." };
        if (to === ROLLING) return { key: "roll", one: "It rolls over.", many: (n) => `It rolls over and over.` };
        if (to === CRAWLING && from !== CRAWLING) return { key: "crawl", one: "It crawls." };
        if (to === RISING) return { key: "rising", one: "It tries to get up." };
        if (from === RISING && (to === STANDING || to === KNEELING)) return { key: "up", one: to === STANDING ? "It is back on its feet." : "It gets up onto a knee." };
        if (from === RISING && to === DOWN) return { key: "back", one: "It falls back down." };
        if (to === KNEELING && from === STANDING) return { key: "knee", one: "It drops to a knee." };
        if (to === DRAGGING && from !== DRAGGING && from < LIMP) return { key: "drag", one: "It drags itself along." };
        return null;
      }
      default: return null; // (its caps, blood, pain, breath and waking are inside it)
    }
  }

  // What you only heard of it (`behind`: it was out of your field of view).
  // (creatures 5: a skeleton's blows and falls clatter, an automaton's ring)
  function heard(ev, behind, form = 0, kind = null) {
    const name = kind && kind.name, where = behind ? " behind you" : "";
    if (name === "skeleton" && (ev.kind === "blow" || (ev.kind === "posture" && ev.to === LIMP) || (ev.kind === "wound" && ev.severed))) return { key: "heard:bone", one: `You hear bone clatter${where}.`, many: (n) => `You hear bone clatter${where}.` };
    if (kind && kind.oil && ev.kind === "blow" && (ev.own || ev.by)) return { key: "heard:metal", one: `You hear metal ring${where}.`, many: (n) => `You hear metal ring and ring${where}.` };
    if (kind && kind.oil && ev.kind === "break" && ev.level >= 3) return { key: "heard:grind", one: `You hear grinding${where}.` };
    return formed(heardIt(ev, behind), form);
  }
  function heardIt(ev, behind) {
    const where = behind ? " behind you" : "";
    switch (ev.kind) {
      case "blow": return ev.own || ev.by ? { key: "heard:blow", one: `You hear a blow land${where}.`, many: (n) => `You hear blows land${where}.` } : null;
      case "flinch": return { key: "heard:cry", one: `You hear it cry out${where}.` };
      case "posture": return ev.to === LIMP && ev.from !== LIMP ? { key: "heard:fall", one: `You hear it fall${where}.` } : null;
      case "drop": return { key: "heard:drop", one: `You hear something drop${where}.` };
      case "breathless": return { key: "heard:gasp", one: `You hear it gasping${where}.` };
      case "retch": return { key: "heard:retch", one: `You hear it retching${where}.` };
      case "wound": return ev.severed ? { key: "heard:cut", one: `You hear a wet cut and a fall${where}.` } : null;
      default: return null;
    }
  }
  // How far (m) an event carries to the ear (Noise.KINDS' reaches), 0: silent.
  function reach(ev) {
    switch (ev.kind) {
      case "blow": case "flinch": return 8;
      case "posture": case "drop": return 5;
      case "wound": return ev.severed ? 5 : 0;
      case "breathless": case "retch": return 3;
      default: return 0;
    }
  }

  // ---- the report ----

  const CAUSE_ONE = { blow: null, fall: "A hard fall", spikes: "Spikes", fire: "Burned", water: "Went under the water", smoke: "Breathed smoke", blood: "Fainted from loss of blood", breath: "Blacked out for want of air" };
  // A harm's words, without its count: { head (its first words, by count),
  // rest (after the head) }.
  // (creatures 1b: `hide`, the body's skin is a hide: the orc's)
  // (creatures 5: `hide` may be the body's kind row, Creature.row's: its
  // `hide`, and its slots' words, `words`, the automaton's "core", "pump",
  // "oil line", a skeleton's "core")
  function harmWords(h, hide = false) {
    const kind = hide && typeof hide === "object" ? hide : null;
    if (kind) hide = !!kind.hide;
    const W = (kind && kind.words) || {};
    const into = (slot, man) => (W[slot] ? `into the ${W[slot]}` : man);
    const where = h.part === 255 ? null : part(h.part), w = weaponWord(h.weapon);
    const by = w ? ` by the ${w}` : "";
    const has = (t) => ((h.reached >>> T[t]) & 1) === 1;
    const what = [];
    if (h.cause === "grapple") {
      // (grappling, slice 2: a wrench that put a joint out, a squeeze, a throw)
      const level = h.broke & 0xf, segment = h.broke >> 4;
      if (level) what.push(`put the ${segmentWord(h.part, segment).replace(/^(left|right) /, "")} out of joint`);
    }
    if (h.cause === "blow" || h.cause === "fall" || h.cause === "spikes") {
      // how deep it went
      if (has("brain")) what.push(into(T.brain, "into the brain"));
      if (has("heart")) what.push(into(T.heart, "into the heart"));
      if (has("lung")) what.push(into(T.lung, "into a lung"));
      if (has("liver")) what.push("into the liver");
      if (has("spleen")) what.push("into the spleen");
      if (has("stomach") || has("intestine") || has("gut")) what.push(into(T.gut, "into the gut"));
      if (has("eyeLeft") || has("eyeRight")) what.push(W[T.eyeLeft] ? `put out the ${has("eyeLeft") ? "left" : "right"} ${W[T.eyeLeft]}` : `put out the ${has("eyeLeft") ? "left" : "right"} eye`);
      if (h.part === NECK && has("nerve")) what.push(W[T.nerve] ? `cut the ${W[T.nerve]}` : "cut the cord");
      // (cords) a tendon by where it runs; the feeling nerve numbs
      if (has("tendon")) what.push(h.part === 5 || h.part === 9 ? "cut the wrist tendons" : h.part === 13 || h.part === 15 ? "cut the heel cord" : "cut the hamstring");
      if (has("sense") && !W[T.nerve]) what.push("cut the feeling");
      if (has("artery")) what.push(W[T.artery] ? `opened an ${W[T.artery]}` : "opened the artery");
      if (!what.length) {
        const bone = W[T.bone] || "bone", muscle = W[T.muscle] || "muscle";
        if (has("bone") && !(h.broke & 0xf)) what.push(h.what === 2 && W[T.bone] ? `crushed the ${bone}` : `to the ${bone}`);
        else if (has("muscle")) what.push(h.what === 2 ? `crushed the ${muscle}` : `through the ${muscle}`);
        else if (has("fat") || has("skin")) what.push(h.what === 2 ? "bruised" : hide ? "into the hide" : "skin deep");
      }
      const level = h.broke & 0xf, segment = h.broke >> 4;
      // (fix-ups, call 5) the torso's: how many ribs it broke; the head's:
      // the skull cracked or crushed
      if (level && h.part === TORSO) what.push(segment > 1 ? `broke ${count(segment)} ribs` : "broke a rib");
      else if (level && h.part === HEAD) what.push(level >= 2 ? "crushed the skull" : "cracked the skull");
      else if (level) what.push(`${level >= 3 && kind && kind.oil ? "jammed" : level >= 3 ? "dislocated" : level >= 2 ? "broke" : "cracked"} the ${segmentWord(h.part, segment).replace(/^(left|right) /, "")}`);
      if (h.severed) {
        // the highest part it freed
        const order = [HEAD, NECK, TORSO, HIPS, 4, 8, 12, 14, 5, 9, 13, 15, 6, 10, 7, 11];
        const top = order.find((p) => (h.severed >> p) & 1);
        if (top !== undefined) what.push(top === TORSO || top === HIPS ? "cut the body in two" : `took off the ${offWord(top)}`);
      }
    }
    const stops = [];
    const s = h.stopped;
    if ((s >> GRASP_LEFT) & 1) stops.push("the left hand stopped closing");
    if ((s >> GRASP_RIGHT) & 1) stops.push("the right hand stopped closing");
    if ((s >> STAND_LEFT) & 1) stops.push("the left leg gave way");
    if ((s >> STAND_RIGHT) & 1) stops.push("the right leg gave way");
    if ((s >> EYE_LEFT) & 1 && !what.some((x) => x.includes("eye"))) stops.push("the left eye went dark");
    if ((s >> EYE_RIGHT) & 1 && !what.some((x) => x.includes("eye"))) stops.push("the right eye went dark");
    if ((s >> CONSCIOUS) & 1 && h.cause !== "blood" && h.cause !== "breath") stops.push("knocked senseless");
    let head, tail;
    if (h.cause === "blow") {
      const shot = w === "round"; // (firearms: a round's wound is a shot, from a gun, not a stab "by the round")
      const kind = shot ? ["A shot", "shots"] : h.what === 1 ? ["A cut", "cuts"] : h.what === 3 ? ["A stab", "stabs"] : ["A blow", "blows"];
      head = (n) => (n > 1 ? `${cap(count(n))} ${kind[1]}` : kind[0]);
      tail = `${where ? ` to the ${where}` : ""}${shot ? "" : by}`;
    } else if (h.cause === "fall") {
      head = (n) => (n > 1 ? `${cap(count(n))} hard falls` : "A hard fall");
      tail = where ? ` on the ${where}` : "";
    } else if (h.cause === "spikes") {
      head = () => "Spikes";
      tail = where ? ` into the ${where}` : "";
    } else if (h.cause === "fire") {
      head = () => "Burned";
      tail = where ? ` on the ${where}` : "";
    } else if (h.cause === "grapple") {
      // (grappling, slice 2)
      const how = h.part === NECK ? "Throttled" : (h.broke & 0xf) ? "Wrenched" : "Thrown down";
      head = (n) => (n > 1 ? `${how} ${n === 2 ? "twice" : `${count(n)} times`}` : how);
      tail = "";
    } else if (h.cause === "water") {
      head = (n) => (n > 1 ? `Went under the water ${n === 2 ? "twice" : `${count(n)} times`}` : "Went under the water");
      tail = "";
    } else {
      head = () => CAUSE_ONE[h.cause] || "Hurt";
      tail = "";
    }
    const said = [what.join(", "), stops.join("; ")].filter((x) => x).join("; ");
    return { head, rest: `${tail}${said ? `: ${said}` : ""}.` };
  }

  // How a death is told at the end of a column.
  // (creatures 5, design 11.3: `kind`, Creature.row's, its `ended` by
  // cause: "Its core was smashed.", "Its oil ran out. It seized.")
  function killedWords(d, kind = null) {
    if (!d) return "Lived.";
    const end = kind && kind.ended && kind.ended[d.cause];
    if (end) return end;
    const c = window.Mortal ? Mortal.cause(d) : d.cause;
    return c ? `${c}.` : "Died.";
  }

  // The report's columns from Net's decoded `report` ({ deaths: Map body →
  // death, harms: [{ body, seq, agoMs, by, weapon, attack, variant, cause,
  // part, what, reached, broke, severed, stopped }] }); `names` ({ body →
  // title }). Harms that read the same one after another are joined, with
  // their count.
  // (creatures 1a: `forms` { body → form }: a woman's column is named so;
  // its lines name no one)
  function report(msg, names = { 1: "You", 2: "The clone" }, forms = {}, kinds = {}) {
    const columns = [];
    for (const body of [1, 2]) {
      const harms = (msg.harms || []).filter((h) => h.body === body).sort((a, b) => a.seq - b.seq);
      const lines = [];
      let last = null;
      for (const h of harms) {
        const w = harmWords(h, kinds[body] || false);
        const sameAs = last && last.rest === w.rest && last.head(2) === w.head(2);
        if (sameAs) {
          last.n += 1;
          lines[lines.length - 1] = `${last.head(last.n)}${last.rest}`;
        } else {
          last = { ...w, n: 1 };
          lines.push(`${w.head(1)}${w.rest}`);
        }
      }
      if (!lines.length) lines.push("Untouched.");
      const title = names[body] || `Body ${body}`, kind = body !== 1 ? kinds[body] : null;
      const named = kind && kind.a && kind.kind ? `${title}, ${kind.a}` : forms[body] === 1 && body !== 1 ? `${title}, a woman` : title;
      columns.push({ body, title: named, lines, killed: killedWords(msg.deaths ? msg.deaths.get(body) : null, body !== 1 ? kinds[body] : null), dead: !!(msg.deaths && msg.deaths.get(body)) });
    }
    return { columns };
  }

  return { knobs, knob, create, push, shown, clear, snap, changes, blow, felt, seen, heard, reach, report, harmWords, killedWords, PARTS, STANDING, LIMP, DOWN, RISING };
})();
