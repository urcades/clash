// The old words (Ed, 2026-12-25: "the first expression of a FFX-like
// language-acquisition optional side-quest ... basically a collecting game
// that has actual utility in understanding the game's world").
//
// The town's names are old ones worn down. Here and there the old ones are
// still cut in stone, whole: LOBADEKI by the inn's door, which everybody
// calls Lob House. A name is two pieces. Eight stones about the town, a
// picture and a word each, give a piece its meaning for good; and because
// the same pieces turn up again, a name or two can be worked out without
// them: the player pencils a guess, and the pieces of a name are inked
// together, once every one of them is right and the book is shut on it.
//
// What a name says is true, and of use: which way a crew's chalk points,
// and which of the two hollows in a door under the quay to press. Nothing
// else needs them. The stones, the chalk and the road: tools/tower-words.py;
// the dagger in the crew's bundle: gear.rs.
//
// All of it is flags of the talk (kept as long as a game is, and gone with a
// new one): word-<piece> true (a stone's) or "pencil", seen-<name>,
// wordGuess { piece: a meaning }, wordsCant (how the crews turn a word).
//
//   Words.PIECES, NAMES, THINGS
//   Words.near(eye, dir, feet, flags) → the stone looked at within reach, { key, name, d } or null
//   Words.knows(flags, piece); Words.read(flags, name) → whether all of it is known
//   Words.gloss(flags, name) → [{ text, piece, en, sure }] as the book shows it
//   Words.locked(door, flags, feet) → a door of the sunk road the player has not worked
//   Words.settle(flags) inks what was guessed right; Words.news(flags) → what to say of what is newly known
//   Words.blanks(flags) → the pieces seen and not known, in the book's order; Words.turn(flags, piece, by) the next guess
//   WordsBook (the page's part): open(flags), close(), key(code, flags) → false when it shuts, isOpen()
window.Words = (() => {
  // the pieces the town's stones hold: what they mean, how they are said
  const PIECES = {
    bie: { en: "road", said: "BEE-eh", from: "the waystone on the square" },
    ont: { en: "sunk", said: "ont", from: "the flood stone, on the Tower's side" },
    ura: { en: "water", said: "OO-ra", from: "the fountain's foot" },
    birol: { en: "round", said: "bee-ROLL", from: "the smith's old millstone" },
    goi: { en: "high", said: "goy", from: "the outfitter's wall" },
    zubi: { en: "bridge", said: "SOO-bee", from: "the buyer's wall" },
    deki: { en: "house", said: "DEH-kee", from: "the Hall, over the benches" },
    loba: { en: "sleep", said: "LO-ba", from: "the healer's front wall" },
  };
  const MEANINGS = ["bridge", "fire", "gate", "high", "house", "night", "old", "road", "round", "sleep", "sunk", "water"];
  // the names cut whole. `parts`: [as cut, piece (null: nothing to be made of it)]
  const NAMES = {
    lobadeki: { parts: [["LOBA", "loba"], ["DEKI", "deki"]], en: "sleep-house", now: "the Lob House", at: "the inn", truth: "It was a house to sleep in before there was a town to have an inn." },
    zubigoi: { parts: [["ZUBI", "zubi"], ["GOI", "goi"]], en: "high bridge", now: "High Bridge", at: "the canal", truth: "It isn't high. Nobody calls a bridge the high one unless there's a low one." },
    urabirol: { parts: [["URA", "ura"], ["BIROL", "birol"]], en: "round water", now: "the Birolwater", at: "the canal", truth: "It comes back to where it starts. It wasn't dug to go anywhere. It was dug to go round something." },
    goibie: { parts: [["GOI", "goi"], ["BIE", "bie"]], en: "high road", now: "High Road", at: "the Tower's stair", truth: "The street took the name. The stone never meant the street. They called the Tower a road." },
    ontobie: { parts: [["ONTO", "ont"], ["BIE", "bie"]], en: "sunk road", now: "", at: "the door under the quay", truth: "It goes under the water, and comes up on the Tower's side." },
  };
  const ORDER = Object.keys(NAMES);
  const has = (flags, k) => !!flags[k];
  const knows = (flags, piece) => has(flags, `word-${piece}`);
  const read = (flags, name) => NAMES[name].parts.every(([, p]) => knows(flags, p));
  const guess = (flags, piece) => (flags.wordGuess && flags.wordGuess[piece]) || null;
  const gloss = (flags, name) => NAMES[name].parts.map(([text, piece]) => (knows(flags, piece) ? { text, piece, en: PIECES[piece].en, sure: true } : { text, piece, en: guess(flags, piece), sure: false }));
  const seen = (flags) => ORDER.filter((n) => has(flags, `seen-${n}`));
  const found = (flags) => Object.keys(PIECES).filter((p) => knows(flags, p));

  // ---- the pencil
  function blanks(flags) {
    const out = [];
    for (const n of seen(flags)) for (const [, p] of NAMES[n].parts) if (!knows(flags, p) && !out.includes(p)) out.push(p);
    return out;
  }
  // (a meaning already settled for one piece is not offered for another)
  function turn(flags, piece, by) {
    const taken = found(flags).map((p) => PIECES[p].en), free = [null, ...MEANINGS.filter((m) => !taken.includes(m))];
    const at = Math.max(0, free.indexOf(guess(flags, piece)));
    flags.wordGuess = { ...(flags.wordGuess || {}), [piece]: free[(at + by + free.length) % free.length] };
  }
  function settle(flags) {
    for (const n of seen(flags)) {
      const left = NAMES[n].parts.map(([, p]) => p).filter((p) => !knows(flags, p));
      if (left.length && left.every((p) => guess(flags, p) === PIECES[p].en)) for (const p of left) flags[`word-${p}`] = "pencil";
    }
  }
  // what has come to be known since this was last asked, a line each
  function news(flags) {
    const told = flags.wordsTold || [], out = [], now = [...told];
    const say = (k, line) => { if (!told.includes(k)) { now.push(k); out.push(line); } };
    for (const n of seen(flags)) if (!read(flags, n)) say(`seen-${n}`, `${NAMES[n].parts.map(([t]) => t).join("")}. You copy it down.`);
    for (const p of found(flags)) say(p, `${p.toUpperCase()}: ${PIECES[p].en}.`);
    for (const n of seen(flags)) if (read(flags, n)) say(`read-${n}`, `${NAMES[n].parts.map(([t]) => t).join("")}: ${NAMES[n].en}.`);
    if (out.length && !told.length) out.push("J opens your book of words.");
    if (out.length) flags.wordsTold = now;
    return out;
  }

  // ---- the sunk road's two doors: shut fast until one has been worked, and
  // never against anybody inside
  const DOORS = ["door-words-quay", "door-words-yard"];
  const inRoad = (feet) => !!feet && feet[1] < -1.6 && feet[2] > 151.5 && feet[2] < 186 && feet[0] > -21.6 && feet[0] < (feet[2] > 184 ? -11.12 : -14);
  const locked = (door, flags, feet) => DOORS.includes(door) && !flags.roadOpen && !inRoad(feet);

  // ---- what can be looked at: where, how it is offered, and when it is not
  const THINGS = [
    { key: "stone-ura", at: [0.1, 0.62, 213.44], name: "look at the fountain's foot" },
    { key: "stone-deki", at: [7.36, 1.5, 233.0], name: "look at the old stone" },
    { key: "stone-loba", at: [20.26, 1.45, 162.54], name: "look at the old stone" },
    { key: "stone-goi", at: [24.42, 1.48, 196.16], name: "look at the old stone" },
    { key: "stone-birol", at: [35.2, 0.75, 195.95], name: "look at the millstone" },
    { key: "stone-zubi", at: [-16.4, 1.4, 221.2], name: "look at the old stone" },
    { key: "stone-bie", at: [-14.09, 0.95, 209.4], name: "look at the waystone" },
    { key: "stone-ont", at: [24.6, 1.05, 163.62], name: "look at the flood stone" },
    { key: "sign-lobadeki", at: [-16.45, 1.45, 199.5], name: "read the stone by the door" },
    { key: "sign-zubigoi", at: [5.85, 1.1, 186.37], name: "read the stone" },
    { key: "sign-urabirol", at: [12.4, 1.1, 184.77], name: "read the stone" },
    { key: "sign-goibie", at: [10.0, 1.42, 129.05], name: "read the stone" },
    { key: "sign-ontobie", at: [-11.0, -0.9, 185.25], name: "feel along the door", unless: "roadOpen" },
    { key: "sign-ontobie-yard", at: [-16.12, -2.1, 151.4], name: "feel along the door", unless: "roadOpen" },
    { key: "sign-chalk", at: [-33.77, 0.95, 185.3], name: "look at the chalk" },
    { key: "chalk-mark", at: [39.62, 0.2, 184.3], name: "look at the chalk" },
    { key: "crew-bundle", at: [39.4, -3.95, 182.3], name: "look at the oilcloth" },
    { key: "road-line", at: [-15.4, -2.62, 181.0], name: "look at the black line" }, { key: "road-line", at: [-16.86, -2.62, 170.0], name: "look at the black line" },
    { key: "road-carving", at: [-21.26, -2.1, 157.2], name: "look at the carving" },
    { key: "road-bars", at: [-18.9, -3.5, 159.8], name: "look through the bars" },
    { key: "road-bed", at: [-14.8, -3.4, 155.0], name: "look at the blanket" },
  ];
  const REACH = 2.3, CONE = Math.cos(0.36);
  function near(eye, dir, feet, flags) {
    let best = null;
    for (const t of THINGS) {
      const dx = t.at[0] - eye[0], dy = t.at[1] - eye[1], dz = t.at[2] - eye[2], len = Math.hypot(dx, dy, dz);
      if (len > REACH || flags[t.unless] || (dx * dir[0] + dy * dir[1] + dz * dir[2]) / len < CONE) continue;
      const d = Math.hypot(dx, dz);
      if (!best || d < best.d) best = { key: t.key, name: t.name, d };
    }
    return best;
  }

  // ---- what is said of them
  const LEAVE = { say: "Leave it.", end: true };
  const stone = (piece, name, say) => ({ name, start: "hi", nodes: { hi: { say, choices: [{ say: "Write it down.", unless: `word-${piece}`, set: `word-${piece}`, end: true }, LEAVE] } } });
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  // what the player can make of a name, from what is known of it
  function making(flags, name) {
    const N = NAMES[name], k = N.parts.filter(([, p]) => knows(flags, p));
    if (k.length === N.parts.length) return `${cap(N.en)}. ${N.truth}`;
    if (k.length) return `${cap(k[0][1])} is ${PIECES[k[0][1]].en}. The rest you don't have.`;
    return "Two words, by the look of them, that have stood next to each other a long time.";
  }
  const sign = (name, title, say) => ({ name: title, start: "hi", nodes: { hi: { say: (f) => `${say} ${making(f, name)}`, set: `seen-${name}`, choices: [LEAVE] } } });
  const door = (which) => ({
    name: "A stone door", start: "hi",
    nodes: {
      hi: {
        say: (f) => `ONTOBIE, cut right across it. ${read(f, "ontobie") ? "Sunk road." : making(f, "ontobie")} It's wet, and cold air comes out all round the edge. There's no ring and no lock. Under each half of the name a hollow is worn, the size of a palm.`,
        set: "seen-ontobie",
        choices: [
          { say: (f) => `Press the hollow under ONTO${knows(f, "ont") ? ", sunk" : ""}.`, to: "wrong" },
          { say: (f) => `Press the hollow under BIE${knows(f, "bie") ? ", road" : ""}.`, set: "roadOpen", go: `open door-words-${which}` },
          { say: "Put your shoulder to it.", to: "push" },
          LEAVE ],
      },
      wrong: { say: "Something shifts, a long way in. A cupful of canal runs out over your wrist and stops. The door hasn't moved.", choices: [{ say: "Try again.", to: "hi" }, LEAVE] },
      push: { say: "You might as well push the quay.", choices: [{ say: "Try something else.", to: "hi" }, LEAVE] },
    },
  });
  const SCRIPTS = {
    "stone-ura": stone("ura", "The fountain's foot", "The bottom course is older than the rest and a different stone. Three rows of waves, and beside them URA. The splash has kept it clean."),
    "stone-deki": stone("deki", "An old stone in the wall", "They've built the Hall round it. A roof, a door, two windows, the way a child draws one, and DEKI. Somebody waiting on the bench has given it a chimney in pencil."),
    "stone-loba": stone("loba", "An old stone in the wall", "Somebody lying on a bed, cut in nine or ten strokes, and you'd still not want to wake them. LOBA, it says. There's a shiny place on the shoulder, where people have patted it on their way in."),
    "stone-goi": stone("goi", "An old stone in the wall", "An arrow as tall as the stone, standing on a line and pointing at the sky. GOI. There are heights scratched up the side of it, with children's names."),
    "stone-birol": stone("birol", "A millstone", "Too worn to grind with, too heavy to move, so the shop was built behind it. A ring with a dot in the middle, and BIROL across. It's a wheel. It says so."),
    "stone-zubi": stone("zubi", "An old stone in the wall", "One long arch with a road along the top, and ZUBI under it. There's a buyer's ticket on it, very faded: NOT FOR SALE, HOLDS UP SHOP."),
    "stone-bie": stone("bie", "A waystone", "A bare foot, toes up, and BIE. The foot has been touched until it's a different colour from the rest. While you stand there a porter does it without looking: two fingers, for the road."),
    "stone-ont": stone("ont", "A flood stone", "Three lines for three floods, each lower than the last. Under the lowest is a house with waves over its roof, and ONT. Nobody has cut a date. You'd have to know."),

    "sign-lobadeki": sign("lobadeki", "The stone by the inn's door", "LOBADEKI. It's older than the wall it's in. Lob House, people say, and leave it at that."),
    "sign-zubigoi": sign("zubigoi", "The bridge's stone", "ZUBIGOI, facing whoever comes to cross."),
    "sign-urabirol": sign("urabirol", "A stone by the water", "URABIROL. The Birolwater, everybody calls it, as if there'd been somebody called Birol."),
    "sign-goibie": sign("goibie", "The foot of the Tower's stair", "GOIBIE. High Road is a street, and it's back there across the canal. This is cut on the Tower."),
    "sign-ontobie": door("quay"), "sign-ontobie-yard": door("yard"),
    "sign-chalk": {
      name: "Chalk on the pier", start: "hi", nodes: {
        hi: { say: (f) => {
          const w = "A hook with three strokes under it, a word, and a ladder with an arrow pointing down. The chalk is fresh. ROLURABI. ";
          if (has(f, "wordsCant")) return `${w}Crew talk: the tail's been put in front. Put it back and it's URABIROL.${read(f, "urabirol") ? " The round water. The canal." : ""} And then down a ladder.`;
          return w + (knows(f, "ura") ? "There's water in the middle of it, and nothing you know at either end." : "It isn't cut like the others, and it doesn't sit like the others.");
        }, set: "seenChalk", choices: [LEAVE] },
      },
    },
    "chalk-mark": { name: "Chalk on the kerb", start: "hi", nodes: { hi: { say: (f) => (has(f, "seenChalk") ? "Three strokes, by the head of the ladder. The same hand, and the same chalk." : "Three strokes of chalk, by the head of the ladder. It has rained since the last cart went by, and it hasn't rained since these."), choices: [LEAVE] } } },
    "crew-bundle": {
      name: "A bundle on the canal bed", start: "hi", nodes: {
        hi: { say: "Oilcloth, let down on a cord with a stone on the corner. Somebody means to come back for it. There's a paper folded in the top.", set: "stashFound", choices: [{ say: "Read it.", to: "paper" }, LEAVE] },
        paper: { say: "Shares, in a round hand. 'Lanoy four. Solot one. The knife is Hodei's and nobody is to sell it.' And under that: 'He went by the dry road. Not under the bridge, under the WATER. If he comes back it will be by the dry road. Leave him a light.'", choices: [LEAVE] },
      },
    },
    "road-line": { name: "The wall", start: "hi", nodes: { hi: { say: "A black line as thick as a finger, dead level, the whole length of the passage. It comes off on your thumb like soot. Everything above it is mud that has had time to turn to stone. Everything below it was built.", choices: [LEAVE] } } },
    "road-carving": {
      name: "The wall under the houses", start: "hi", nodes: {
        hi: { say: (f) => `A line for the ground. The Tower stands on it, and the Tower hangs from it, foot to foot, the same down to the windows. GOIBIE beside the one. ONTOBIE beside the other, upside down.${read(f, "goibie") && read(f, "ontobie") ? " High road, sunk road." : ""}`, choices: [{ say: "Look at the people.", to: "people" }, LEAVE] },
        people: { say: "A row of them, hand in hand, walking up to the one that stands. Turn your head over and it's a row of them walking up to the other. Whoever cut it didn't think either lot was going down.", set: "roadCarving", choices: [LEAVE] },
      },
    },
    "road-bars": { name: "Bars in the floor", start: "hi", nodes: { hi: { say: "A stair, going on down from here. The bars are old. The lock is new. The air that comes up is warm, and smells of fruit.", choices: [LEAVE] } } },
    "road-bed": { name: "Somebody's things", start: "hi", nodes: { hi: { say: "A blanket, folded. A cup, a good coil of rope. There's oil in all the lamps, and it isn't old.", choices: [LEAVE] } } },
  };

  // ---- the people a word is of use with: a choice more, put before the
  // last (their goodbye), and what they say to it
  const say = (key, choice, nodes) => {
    const s = window.Talk && window.Talk.SCRIPTS[key];
    if (!s) return;
    const c = s.nodes[s.start].choices;
    c.splice(c.length - 1, 0, choice);
    Object.assign(s.nodes, nodes);
  };
  const BYE = window.Talk ? window.Talk.BYE : LEAVE;
  if (window.Talk) {
    window.Talk.add(SCRIPTS);
    say("keeper-inn", { say: "The stone by your door says sleep-house.", to: "wordsHouse", if: ["seen-lobadeki", "word-loba", "word-deki"], unless: "wordsHouse" }, {
      wordsHouse: { say: "Does it. ... Thirty-one years I've told people it's for the man who built it. Lob. I'd given him a bad leg. Well, if that's what it's for, that's what it's for. Take the good room tonight, and I'll see nobody wakes you.", set: ["wordsHouse", "innBed", "innRoom"], choices: [BYE] },
    });
    say("keeper-inn-scholar", { say: "What's the old writing on the stones?", to: "wordsOld" }, {
      wordsOld: { say: "Names. It's two words nearly every time, and the town has kept half of one and chewed the rest. If you want to know what the halves mean, don't ask anyone. Go and look at what they were cut on.", choices: [{ say: "Where?", to: "wordsWhere" }, BYE] },
      wordsWhere: { say: "Wherever somebody needed a good stone and didn't mind it having been used. The Hall has one, over the benches. The healer has one past her last window. The smith built his whole front behind one, and I asked him what it said, and he said it said 'millstone'.", choices: [BYE] },
    });
    say("keeper-inn-singer", { say: "There are two towers. One hangs down.", to: "wordsTwo", if: "roadCarving" }, {
      wordsTwo: { say: "No. ... No, don't tell me where you saw it. I've sixty-one verses of people going up, and I'll not start on the ones who thought they were.", choices: [BYE] },
    });
    say("keeper-inn-rusk", { say: "Who's Hodei?", to: "wordsHodei", if: "stashFound" }, {
      wordsHodei: { say: "He's nobody. He's on the page till I'm told he's not. He'd a wife and good knees, and he went to see where a road went. Somebody fills those lamps. It isn't us.", choices: [BYE] },
    });
  }
  if (window.Tale) {
    window.Tale.add({ heard: [
      { id: "words-cant", who: [["dice1", "Itzal"], ["dice2", "Zuri"]], set: "wordsCant", lines: [[0, "Where's he say he's from?"], [1, "Lanoy."], [0, "There's no Lanoy."], [1, "It's Oyalan, with its tail in front. That's crews. They do it to every word they've got, so you'll not know what they're on about."], [0, "I never know what they're on about."]] },
      { id: "words-cant-2", who: [["keeper-inn-rusk", "Rusk"], ["keeper-inn-teck", "Teck"]], unless: "wordsCant", set: "wordsCant", lines: [[1, "Why do we say it backwards?"], [0, "It's not backwards. It's the tail put in front. Solot, Otsol. Say it."], [1, "Solot. Who's it fooling?"], [0, "You, for three weeks."]] },
    ] });
  }
  return { PIECES, MEANINGS, NAMES, THINGS, SCRIPTS, DOORS, knows, read, guess, gloss, seen, found, blanks, turn, settle, news, locked, inRoad, near };
})();

// The book: the names copied down, each with what is known of its pieces
// under it, and the words found. J opens and shuts it; W S (or the arrows)
// pick a blank, A D try a meaning in it.
window.WordsBook = (() => {
  const W = window.Words;
  const FONT = "ui-monospace,Menlo,Consolas,monospace", TEXT = "#ece9e1", DIM = "rgba(236,233,225,0.55)", GOLD = "#e8c46a";
  const RULE = "rgba(255,255,255,0.16)", KEY = `font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:${DIM};`;
  let el = null, open = false, at = 0;
  const node = (css, text, ...kids) => { const d = document.createElement("div"); d.style.cssText = css; if (text) d.textContent = text; d.append(...kids); return d; };
  const head = (text) => node(`${KEY}height:22px;display:flex;align-items:center;border-bottom:1px solid ${RULE};`, text);
  function draw(flags) {
    if (!el) {
      el = node(`position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(720px,88vw);max-height:78vh;overflow:hidden;z-index:16;pointer-events:none;padding:14px 20px 12px;box-sizing:border-box;background:rgba(12,12,14,0.86);border:1px solid rgba(255,255,255,0.08);border-radius:4px;font:11px/16px ${FONT};color:${TEXT}`);
      document.body.appendChild(el);
    }
    const blanks = W.blanks(flags), on = blanks[at = Math.max(0, Math.min(at, blanks.length - 1))];
    const names = W.seen(flags).map((n) => {
      const N = W.NAMES[n], done = W.read(flags, n);
      const cut = node("display:flex;gap:14px;", null, ...W.gloss(flags, n).map((g) => {
        const here = !g.sure && g.piece === on;
        return node("min-width:64px;", null,
          node(`font-size:18px;line-height:24px;letter-spacing:0.12em;color:${g.sure ? TEXT : "rgba(236,233,225,0.7)"};`, g.text),
          node(`height:18px;display:flex;align-items:center;border-bottom:1px ${g.sure ? "solid transparent" : `${here ? "solid" : "dashed"} ${here ? GOLD : DIM}`};color:${g.sure ? GOLD : here ? TEXT : DIM};${g.sure ? "" : "font-style:italic;"}`, g.en ? (g.sure ? g.en : `${g.en}?`) : here ? "?" : "\u00a0"));
      }));
      return node(`padding:8px 0 9px;border-bottom:1px solid ${RULE};`, null, cut,
        node(`color:${DIM};margin-top:5px;`, [N.at, N.now && `people say ${N.now}`].filter(Boolean).join(" · ")),
        ...(done ? [node("margin-top:2px;", N.truth)] : []));
    });
    if (flags.seenChalk) names.push(node("padding:8px 0 9px;", null,
      node("font-size:18px;line-height:24px;letter-spacing:0.12em;", flags.wordsCant ? "ROLURABI > URABIROL" : "ROLURABI"),
      node(`color:${DIM};margin-top:2px;`, `chalk, under the aqueduct · a ladder, three strokes${flags.wordsCant ? " · crews put the tail in front" : ""}`)));
    const words = W.found(flags).map((p) => {
      const w = W.PIECES[p];
      return node(`padding:5px 0;border-bottom:1px solid ${RULE};`, null,
        node("display:flex;justify-content:space-between;", null, node("letter-spacing:0.12em;", p.toUpperCase()), node(`color:${GOLD};`, w.en)),
        node(`color:${DIM};`, flags[`word-${p}`] === "pencil" ? `${w.said} · worked out` : `${w.said} · ${w.from}`));
    });
    const none = (t) => [node(`color:${DIM};padding:8px 0;`, t)];
    el.replaceChildren(
      node("display:grid;grid-template-columns:3fr 2fr;gap:28px;", null,
        node("min-width:0;", null, head("names cut in stone"), ...(names.length ? names : none("None yet."))),
        node("min-width:0;", null, head("words"), ...(words.length ? words : none("None yet.")))),
      node(`${KEY}margin-top:12px;`, blanks.length ? "W S a blank   A D pencil a meaning   J close" : "J close"));
    el.style.display = "block";
  }
  function show(flags) { open = true; at = 0; draw(flags); }
  function close() { open = false; if (el) el.style.display = "none"; }
  function key(code, flags) {
    if (code === "KeyJ" || code === "Escape") { close(); W.settle(flags); return false; }
    const blanks = W.blanks(flags), dy = { KeyW: -1, ArrowUp: -1, KeyS: 1, ArrowDown: 1 }[code], dx = { KeyA: -1, ArrowLeft: -1, KeyD: 1, ArrowRight: 1 }[code];
    if (blanks.length && dy) at = (at + dy + blanks.length) % blanks.length;
    if (blanks.length && dx) W.turn(flags, blanks[Math.min(at, blanks.length - 1)], dx);
    if (dx || dy) draw(flags);
    return true;
  }
  return { open: show, close, key, isOpen: () => open };
})();
