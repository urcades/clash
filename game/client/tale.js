// The inn's stories (2026-12-23, talk.js holds what is said, inn.js where
// people are): the things in the house that can be looked at, what its
// people say to each other when someone sits near, the seventh room's
// lock, and the dawn that settles what was done the day before. All of it
// is kept in the talk's flags. Pure: no page, no clock but what is given.
//
//   Tale.thing(folk, eye, dir, feet) → the thing looked at within reach, { key, name, d } or null
//   Tale.locked(door, flags) → whether that door (a mechanism's name) is locked to the player
//   Tale.knock(folk, flags) → { say, open } a knock on the seventh room's door; sets its flags
//   Tale.dawn(flags, was, hour) settles the day before when 6:00 has gone by since `was`
//   Tale.create() → H; Tale.hear(H, folk, feet, seated, flags, dt) → { name, text } the line overheard now, or null
window.Tale = (() => {
  const F2 = 7.85, DAWN = 6;
  // where it is, how it is offered; not while somebody is at one of `busy` (Inn.SPOTS)
  const THINGS = [
    { key: "thing-ledger", at: [-23.1, 1.22, 205.1], name: "read the guest book" },
    { key: "thing-old-book", at: [-35.6, F2 + 0.78, 197.45], name: "read the old guest book", busy: ["desk"] },
    { key: "thing-table", at: [-22.0, F2 + 0.78, 198.8], name: "look at the table", busy: ["laid1"] },
    { key: "thing-cradle", at: [-17.8, F2 + 0.45, 200.2], name: "look in the cradle" },
  ];
  const REACH = 1.75, CONE = Math.cos(0.33);
  function thing(folk, eye, dir, feet) {
    let best = null;
    for (const t of THINGS) {
      if (Math.abs(t.at[1] - feet[1] - 0.7) > 0.8 || (t.busy && folk.some((f) => f.kind === "inn" && !f.way && t.busy.includes(f.spot)))) continue;
      const d = t.at.map((v, i) => v - eye[i]), flat = Math.hypot(d[0], d[2]), len = Math.hypot(...d);
      if (flat > REACH || (d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2]) / len < CONE) continue;
      if (!best || flat < best.d) best = { key: t.key, name: t.name, d: flat };
    }
    return best;
  }

  // the seventh room: locked, but with Odo's keys, to one let in, and once
  // there is nobody left in it to hide
  const SEVENTH = "door-inn-room-7";
  const locked = (door, flags) => door === SEVENTH && !["innKeys", "sevenLet", "sevenSoldDay", "sevenNamedDay", "pageCorvinDay"].some((k) => flags[k]);
  function knock(folk, flags) {
    const f = folk.find((o) => o.name === "keeper-inn-seventh");
    if (!f || f.away || f.way || (f.spot !== "laid1" && f.spot !== "bed7")) return { say: "You knock. Nobody. It doesn't sound like a cupboard.", open: false };
    flags.innSeventh = true;
    if (!flags.innPlate) return { say: "You knock. Inside, someone stops moving.", open: false };
    flags.sevenLet = true;
    return { say: "Two knocks, a wait, one knock. A bolt goes back.", open: true };
  }

  // What was chosen shows from the next morning (inn.js `turns`, talk.js
  // `when`): the flag, then its day's.
  function dawn(flags, was, hour) {
    if (was === null || was === undefined) return false;
    const on = (((hour - was) % 24) + 24) % 24, to = (((DAWN - was) % 24) + 24) % 24;
    if (on > 20 || !(on > 0) || to > on || to === 0) return false; // (more than 20 h on is the clock set back)
    if (flags.sevenNamed) flags.sevenNamedDay = true; // (named the night she was sold: there is nobody to fetch)
    else if (flags.sevenSold) flags.sevenSoldDay = true;
    if (flags.sevenKept) flags.sevenKeptDay = true;
    if (flags.pageWenna) flags.pageWennaDay = true;
    if (flags.pageCorvin) flags.pageCorvinDay = true;
    for (const k of Object.keys(DAWNS)) if (flags[k]) flags[DAWNS[k]] = true;
    flags.innKeysBack = !!flags.innKeys;
    flags.innKeys = flags.innPlate = flags.sevenLet = false;
    return true;
  }

  // What is said between two of them: `who` each by name (talk.js) or by
  // the spot they are at, with the name shown. `lines`: [which, words].
  // Heard once each, in this order; `if`, `unless` as a talk's choice's,
  // `set` when the last line is heard.
  const WENNA = ["keeper-inn", "Wenna"], JOSS = ["keeper-inn-barkeep", "Joss"], ODO = ["keeper-inn-porter", "Odo"], MARTA = ["keeper-inn-cook", "Marta"], LINNET = ["keeper-inn-singer", "Linnet"], HASK = ["keeper-inn-sergeant", "Hask"];
  const DICE1 = ["dice1", "A dicer"], DICE2 = ["dice2", "Another"], CARTER = ["long4", "A carter"];
  const HEARD = [
    { id: "carriage", who: [HASK, CARTER], if: "sevenSoldDay", lines: [[1, "They blocked the lane, that carriage. Four horses. For the yard door!"], [0, "Papers were in order."], [1, "She'd no shoes on."], [0, "I said they were in order."]] },
    { id: "stripped", who: [WENNA, ODO], if: "sevenSoldDay", lines: [[1, "Shall I take the second plate off the shelf?"], [0, "Leave it."], [1, "Only it's one over, now. When I count."], [0, "Then count it, Odo."]] },
    { id: "breakfast", who: [WENNA, JOSS], if: "sevenNamedDay", lines: [[1, "She's asked what it costs. A window seat."], [0, "What did you tell her?"], [1, "I said I'd ask."], [0, "Tell her thirty-one years. Tell her it's paid."]] },
    { id: "gloves", who: [DICE1, DICE2], if: "sevenNamedDay", lines: [[0, "That's her. By the booth."], [1, "I thought she'd be taller."], [0, "Eight winters that fellow sat there, and she walks up and gives him a pair of gloves."]] },
    { id: "bench", who: [HASK, CARTER], if: "pageCorvinDay", lines: [[1, "So she never went up at all."], [0, "Not then."], [1, "And the bell stopped, and nobody fell out of the sky."], [0, "Eat your supper. I've to stand outside their house again at eight."]] },
    { id: "mice", who: [WENNA, JOSS], if: "pageWennaDay", lines: [[1, "He took it quiet, the scholar."], [0, "He bowed to me. Mice, I said, and he bowed."], [1, "He knew."], [0, "Of course he knew. He's going to write 'mice'. That was the bow."]] },
    { id: "ruler", who: [WENNA, JOSS], unless: ["pageGiven", "pageHeld"], set: "innPage", lines: [[1, "He's up there with a ruler now. Measuring the stub."], [0, "Let him measure."], [1, "He says mice don't cut straight."], [0, "Then he's never met a tidy one. Pass me that cloth."]] },
    { id: "aired", who: [WENNA, ODO], unless: ["sevenSoldDay", "sevenNamedDay", "pageCorvinDay"], set: "innSeventh", lines: [[0, "It's made up, and aired, and I've put the thick blanket on."], [1, "And no lamp."], [0, "And no lamp."], [1, "Seven keys, then. I make it seven. I made it seven last night."]] },
    { id: "rope", who: [DICE1, DICE2], unless: "odoBell", set: "innBell", lines: [[0, "Know what he did before this? Him with the cups."], [1, "Who, Odo?"], [0, "Bell-ringer. In the gate. One night he let go of the rope and came in here and asked if they needed anyone."], [1, "Your throw."]] },
    { id: "loaf", who: [WENNA, MARTA], set: "innLoaf", lines: [[1, "The loaf was gone again."], [0, "Good."], [1, "Off the ninth step. I put it on the third."], [0, "... Put it on the ninth, then."]] },
    { id: "stair", who: [LINNET, JOSS], unless: ["sevenSoldDay", "sevenNamedDay", "pageCorvinDay"], set: "innSeventh", lines: [[0, "Somebody goes up your back stair after midnight. Light feet. She skips the third."], [1, "House has nobody on the back stair."], [0, "She's got a lovely rhythm, for nobody."], [1, "Sing something else, Lin."]] },
    { id: "glove", who: [HASK, CARTER], unless: ["sevenSoldDay", "sevenNamedDay", "sevenKeptDay", "pageCorvinDay"], set: "innBooth", lines: [[1, "Who's that keeps the back booth, nights?"], [0, "Man from one of the good houses. Sits, drinks water, looks at the ceiling."], [1, "What's on the ceiling?"], [0, "The floor above."]] },
    { id: "verse", who: [LINNET, JOSS], lines: [[1, "How long is it now, the song?"], [0, "Sixty-one verses. I get through it by half past eleven if nobody cries."], [1, "Somebody always cries."], [0, "It's generally the sergeant."]] },
    { id: "ninth", who: [DICE1, DICE2], lines: [[1, "Would you go up? For money?"], [0, "How much money?"], [1, "All of it."], [0, "And who'd I spend it on up there? Throw."]] },
  ];
  const NEAR = 3.2, SAT = 4.6, REST = 14; // m standing, m seated; s between one exchange and the next
  const create = () => ({ now: null, k: 0, left: 0, rest: 4 });
  const long = (text) => 1.5 + text.length * 0.052; // s a line stays
  function find(folk, [id]) {
    const f = folk.find((o) => o.kind === "inn" && (o.name === id || o.spot === id));
    return f && !f.way && !f.away && f.pose !== "lie" && f.settled >= 1 && !f.talk ? f : null;
  }
  function together(folk, x, feet, reach) {
    const a = find(folk, x.who[0]), b = a && find(folk, x.who[1]);
    if (!b || Math.abs(a.y - b.y) > 1 || Math.abs(a.y - feet[1]) > 1.4 || Math.hypot(a.x - b.x, a.z - b.z) > 4.5) return false;
    return Math.min(Math.hypot(a.x - feet[0], a.z - feet[2]), Math.hypot(b.x - feet[0], b.z - feet[2])) <= reach;
  }
  function hear(H, folk, feet, seated, flags, dt) {
    const reach = seated ? SAT : NEAR, ok = window.Talk.holds;
    if (H.now) {
      if (!together(folk, H.now, feet, reach + 1)) { H.now = null; H.rest = 3; return null; } // (walked off: they begin again another time)
      H.left -= dt;
      if (H.left <= 0) {
        H.k++;
        if (H.k >= H.now.lines.length) {
          flags[`heard-${H.now.id}`] = true;
          if (H.now.set) flags[H.now.set] = true;
          H.now = null; H.rest = REST;
          return null;
        }
        H.left = long(H.now.lines[H.k][1]);
      }
    } else {
      H.rest -= dt;
      if (H.rest > 0) return null;
      H.rest = 0.5;
      const x = HEARD.find((e) => !flags[`heard-${e.id}`] && ok(e.if, flags) && ![].concat(e.unless || []).some((k) => flags[k]) && together(folk, e, feet, reach));
      if (!x) return null;
      H.now = x; H.k = 0; H.left = long(x.lines[0][1]);
    }
    const [w, text] = H.now.lines[H.k];
    return { name: H.now.who[w][1], text };
  }
  // (the shops, each in its own file) more things to look at, and more to
  // overhear, as THINGS and HEARD are; what one house's `turns` need settled
  // at dawn: { flag: the flag its morning sets }
  const DAWNS = {};
  function add({ things = [], heard = [], dawns = {} }) { THINGS.push(...things); HEARD.push(...heard); Object.assign(DAWNS, dawns); }
  return { add, THINGS, HEARD, SEVENTH, thing, locked, knock, dawn, create, hear };
})();
