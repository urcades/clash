// The inn's stories (2026-12-23, talk.js holds what is said, inn.js where
// people are): the things in the house that can be looked at, what its
// people say to each other when someone sits near, the seventh room's
// lock, and the dawn that settles what was done the day before. All of it
// is kept in the talk's flags. Pure: no page, no clock but what is given.
//
//   Tale.thing(folk, eye, dir, feet) → the thing looked at within reach, { key, name, d } or null
//   Tale.locked(door, flags, feet) → whether that door (a mechanism's name) is locked to the player there
//   Tale.knock(folk, flags, door) → { say, open } a knock on a locked door; sets its flags
//   Tale.been(feet, flags) marks the night room seen once the player stands in it
//   Tale.dawn(flags, was, hour) settles the day before when 6:00 has gone by since `was`
//   Tale.create() → H; Tale.hear(H, folk, feet, seated, flags, dt) → { name, text } the line overheard now, or null
window.Tale = (() => {
  const F2 = 7.85, C = -2.9, DAWN = 6;
  const CREW = ["tally", "card1", "card2", "card3", "card4", "coals", "haul", "lookout"]; // the night room's places (Inn.SPOTS)
  // where it is, how it is offered; not while somebody is at one of `busy` (Inn.SPOTS), or only while somebody is at one of `by`
  const THINGS = [
    { key: "thing-ledger", at: [-23.1, 1.22, 205.1], name: "read the guest book" },
    { key: "thing-old-book", at: [-35.6, F2 + 0.78, 197.45], name: "read the old guest book", busy: ["desk"] },
    { key: "thing-table", at: [-22.0, F2 + 0.78, 198.8], name: "look at the table", busy: ["laid1"] },
    { key: "thing-cradle", at: [-17.8, F2 + 0.45, 200.2], name: "look in the cradle" },
    { key: "thing-crate", at: [-32.0, C + 0.55, 201.6], name: "look in the crate", busy: CREW },
    { key: "thing-crate-watched", at: [-32.0, C + 0.55, 201.6], name: "look in the crate", by: CREW },
    { key: "thing-tally", at: [-20.1, C + 0.95, 205.4], name: "read the reckoning", busy: ["tally"] },
    { key: "thing-boots", at: [-24.7, C + 0.35, 207.0], name: "look at the boots" },
    { key: "thing-drain", at: [-17.8, C + 1.1, 195.8], name: "look through the grating" },
  ];
  const REACH = 1.75, CONE = Math.cos(0.33);
  function thing(folk, eye, dir, feet) {
    let best = null;
    const at = (spots) => folk.some((f) => f.kind === "inn" && !f.way && spots.includes(f.spot));
    for (const t of THINGS) {
      if (Math.abs(t.at[1] - feet[1] - 0.7) > 0.8 || (t.busy && at(t.busy)) || (t.by && !at(t.by))) continue;
      const d = t.at.map((v, i) => v - eye[i]), flat = Math.hypot(d[0], d[2]), len = Math.hypot(...d);
      if (flat > REACH || (d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2]) / len < CONE) continue;
      if (!best || flat < best.d) best = { key: t.key, name: t.name, d: flat };
    }
    return best;
  }

  // the seventh room: locked, but with Odo's keys, to one let in, and once
  // there is nobody left in it to hide
  // The cellar's: with Odo's key, and once whoever had it to themselves
  // has let you in on it or gone. Neither keeps anybody in.
  const SEVENTH = "door-inn-room-7", CELLAR = "door-inn-cellar";
  const locked = (door, flags, feet = null) => (door === SEVENTH ? !(feet && feet[2] < 201.2) && !["innKeys", "sevenLet", "sevenSoldDay", "sevenNamedDay", "pageCorvinDay"].some((k) => flags[k])
    : door === CELLAR ? !(feet && feet[2] > 209.13) && !["innCellarKey", "cellarQuiet", "cellarHaskDay", "ringJoss"].some((k) => flags[k]) : false);
  function been(feet, flags) {
    if (feet[1] < -2 && feet[0] > -33.2 && feet[0] < -19 && feet[2] > 197.6 && feet[2] < 207.3) flags.cellarSeen = true;
  }
  function knock(folk, flags, door = SEVENTH) {
    if (door === CELLAR) {
      flags.innCellar = true;
      return folk.some((o) => o.kind === "inn" && !o.way && CREW.includes(o.spot))
        ? { say: "You knock. A long way down, a laugh stops in the middle.", open: false }
        : { say: "You knock. It sounds like a stair, and a good deal of it.", open: false };
    }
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
    // (the crews go up at first light, and take whoever they were left to take)
    if (flags.pellRota && !flags.pellSpared && !flags.cellarHask && !flags.ringJoss && !flags.cellarHaskDay) flags.pellGoneDay = true;
    flags.pellRota = false;
    for (const k of ["cellarQuiet", "cellarHask", "ringStolen", "ringJoss", "ringAldis", "ringTrue"]) if (flags[k]) flags[`${k}Day`] = true;
    for (const k of Object.keys(DAWNS)) if (flags[k]) flags[DAWNS[k]] = true;
    flags.innKeysBack = !!(flags.innKeys || flags.innCellarKey);
    flags.innKeys = flags.innCellarKey = flags.innPlate = flags.sevenLet = false;
    return true;
  }

  // What is said between two of them: `who` each by name (talk.js) or by
  // the spot they are at, with the name shown. `lines`: [which, words].
  // Heard once each, in this order; `if`, `unless` as a talk's choice's,
  // `set` when the last line is heard.
  const WENNA = ["keeper-inn", "Wenna"], JOSS = ["keeper-inn-barkeep", "Joss"], ODO = ["keeper-inn-porter", "Odo"], MARTA = ["keeper-inn-cook", "Marta"], LINNET = ["keeper-inn-singer", "Linnet"], HASK = ["keeper-inn-sergeant", "Hask"];
  const RUSK = ["keeper-inn-rusk", "Rusk"], MAREN = ["keeper-inn-maren", "Maren"], TECK = ["keeper-inn-teck", "Teck"], ALDIS = ["keeper-inn-widow", "Aldis"], PELL = ["keeper-inn-potboy", "Pell"];
  const CARD1 = ["card1", "A man with cards"], CARD2 = ["card2", "The woman beside him"];
  const DICE1 = ["dice1", "Itzal"], DICE2 = ["dice2", "Zuri"], CARTER = ["long4", "A carter"];
  const HEARD = [
    { id: "wardens", who: [WENNA, JOSS], if: "cellarHaskDay", lines: [[0, "Forty crates. Up my stair, through my kitchen."], [1, "I was going to tell you."], [0, "You were going to buy my house, Joss, with a room full of dead men's boots under it."], [1, "... I was going to tell you."]] },
    { id: "cupful", who: [HASK, CARTER], if: "cellarHaskDay", lines: [[1, "They'll make you a captain."], [0, "They've made me a statement. Nine pages."], [1, "And the ones down there?"], [0, "Gone up the drain like water. It was a drain."]] },
    { id: "wetfeet", who: [CARD1, CARD2], if: "cellarQuietDay", lines: [[0, "That's the one from upstairs. Don't cover your cards, they won't look."], [1, "I'm not covering. I'm folding."], [0, "On that hand?"], [1, "It's a stranger's luck. I'd rather lose to you."]] },
    { id: "shortcrate", who: [RUSK, TECK], if: "ringStolenDay", lines: [[1, "It was there when I counted."], [0, "And then it wasn't. So it goes on the page."], [1, "Whose page?"], [0, "Whose cellar is it?"]] },
    { id: "onepot", who: [WENNA, MARTA], if: "pellGoneDay", lines: [[1, "He's left the pots soaking. He never soaks them."], [0, "He'll be back by supper."], [1, "He's taken the whole rope, Wenna. He only had half."], [0, "... By supper."]] },
    { id: "twoloaves", who: [WENNA, MARTA], if: "ringTrueDay", lines: [[1, "That's two loaves you've got there."], [0, "I can count."], [1, "She'll never look on the ninth step. Nobody told her."], [0, "I told her."]] },
    { id: "thetab", who: [WENNA, JOSS], if: "ringAldisDay", unless: "ringTrueDay", lines: [[1, "She came round my side of the bar and asked for the cloth."], [0, "And you gave it her."], [1, "She only did the numbers. She left his name for me to do."], [0, "Have you?"], [1, "It's a good board. It's not in anybody's way."]] },
    { id: "freeman", who: [WENNA, JOSS], if: "ringJossDay", lines: [[1, "I've cleared something. A debt. I'll be a better barman for it."], [0, "You've been whistling."], [1, "Have I?"], [0, "She was in the room, Joss."]] },
    { id: "ringfinger", who: [RUSK, CARTER], if: "ringJossDay", lines: [[1, "That's a wedding ring."], [0, "It's a ring."], [1, "It doesn't fit you."], [0, "It'll stretch, or I'll shrink."]] },
    { id: "rota", who: [RUSK, TECK], unless: ["cellarHaskDay", "ringJossDay", "pellGoneDay", "pellSpared"], set: "innPell", lines: [[1, "He's quick, the pot-boy. He's been past the second landing on his own and come back."], [0, "How heavy?"], [1, "Nothing. Wet, he's nothing."], [0, "Then he goes first. Say it's an honour."]] },
    { id: "boots", who: [CARD1, CARD2], lines: [[1, "Those are good boots, third from the end."], [0, "They're good boots. They're a nine."], [1, "I'm a nine."], [0, "Then you want to be careful, don't you."]] },
    { id: "singing", who: [CARD1, CARD2], lines: [[0, "You can hear her through the boards. Verse forty."], [1, "Which one's that?"], [0, "Fellow with the ring. She always does it quiet."], [1, "Not quiet enough. Your card."]] },
    { id: "third", who: [MAREN, CARD1], lines: [[1, "Come and play, Maren."], [0, "I can't hold a hand of cards."], [1, "You can hold half of one."], [0, "That's what I get dealt, thanks."]] },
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
  // (of you, and of the weather)
  const ITZAL = ["keeper-inn-itzal", "Itzal"], ZURI = ["keeper-inn-zuri", "Zuri"], DROVER = ["keeper-inn-drover", "The drover"];
  HEARD.unshift(
    { id: "you-warden", who: [HASK, CARTER], if: "knows-inn-killedwarden", lines: [[1, "I'm sorry about your man."], [0, "He'd a list. Bread, lamp oil, a present for the little one. It was in his glove."], [1, "Do they know who?"], [0, "They're in this room, as like as not. Eat your supper."]] },
    { id: "you-killed", who: [WENNA, JOSS], if: "knows-inn-killed", lines: [[1, "Do we serve them?"], [0, "We serve everybody."], [1, "Wenna."], [0, "... Give it them in the tin cup."]] },
    { id: "you-roll", who: [ITZAL, ZURI], if: "knows-inn-rolltold", lines: [[1, "My sister's girl is on that roll."], [0, "I know."], [1, "She's got a doll's bed. They've put her down as a grown woman with a doll's bed."], [0, "Your throw, Zuri. Or not. We can sit."]] },
    { id: "you-hurt", who: [ITZAL, ZURI], if: "knows-inn-hurt", lines: [[1, "That's them. The one with the fists."], [0, "They look smaller."], [1, "They always look smaller sitting down."]] },
    { id: "you-smith", who: [HASK, CARTER], if: "knows-inn-blade", lines: [[1, "I'd have one of hers. The smith's girl's."], [0, "He'd have your hand off for asking."], [1, "He told me himself it was good."], [0, "He told me it was adequate. He was crying."]] },
    { id: "you-strip", who: [WENNA, JOSS], if: "knows-inn-strip", lines: [[1, "Isaura was in. Stood a round."], [0, "Isaura's never stood a round in her life."], [1, "She wanted to know what people have. She'd not known what to ask for."]] },
    { id: "you-out", who: [ITZAL, ZURI], if: "cold-inn", lines: [[0, "Shift your purse."], [1, "It's not them I'm worried about, it's you."], [0, "Shift it anyway."]] },
    { id: "you-in", who: [WENNA, JOSS], if: "warm-inn", lines: [[0, "If they ask for the bill, it's paid."], [1, "Who paid it?"], [0, "It's my inn. I'm telling you it's paid."]] },
    { id: "wet", who: [DROVER, CARTER], if: "skyWet", lines: [[0, "It's coming up the drains, now. As well as down."], [1, "It does that."], [0, "It was warm. The water. Coming up."], [1, "It does that."]] },
    { id: "snow", who: [WENNA, JOSS], if: "skySnow", lines: [[1, "It's not lying on the stair."], [0, "It never lies on the stair."], [1, "I'm only saying. It's lying everywhere else."]] },
  );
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
  return { add, THINGS, HEARD, SEVENTH, CELLAR, thing, locked, knock, been, dawn, create, hear };
})();
