// Regard: what the town thinks of you (2026-12-24, "a universal/global
// system"). Not a score: a list of deeds. Each is remembered with who knows
// of it and since when; word of it goes from those who saw it to those they
// talk to, in hours, by the ways people meet (LINKS); and every circle (a
// house, the Wardens, the crews, the street) makes up its own mind from
// what it has heard, a deed that warms one often cooling another. A deed
// nobody saw, or that is kept quiet, stays with whoever knows it.
//
// It shows in what people say when you speak to them (each brings a thing
// up once), in what they will do for you, and in what is overheard. There
// is nothing on the screen.
//
// Kept by the page (main.js, townKeep "regard"), like the talk's flags.
// Pure: no page, no clock but the hours it is given.
//
// To use it from another house (all of these take more at any time):
//   Regard.add({ circles, links, people, deeds, news })
//     circles { id: { name } }        a group with a mind of its own
//     links   [[from, to, hours]]     word goes that way, taking so long
//     people  { talk key or its beginning, ending in "*": circle }
//     deeds   { id: { flag, from: [circles that know at once], quiet,
//                     minds: { circle: how much it warms (+) or cools (-) },
//                     out: { circle: the same, on top, once you have told it yourself } } }
//             flag: the talk flag (talk.js) that means it was done; quiet: it goes no further
//     news    { id: { circle or "any": what one of them says of it } }; "id!" once you have told it
//     mine    { id: you owning up to it }
//   and in scripts and overheard lines (`if`, `when`, `unless`), the flags
//     warm-<circle>, cold-<circle>, shut-<circle>   what they think of you
//     knows-<circle>-<deed>, knows-<circle>         that they have heard of it, of anything
//
//   Regard.create(saved) → R; Regard.save(R)
//   Regard.step(R, flags, hour) once a frame: the hours passed (a clock 0..24), deeds newly done, and the flags above
//   Regard.did(R, id, { from, who }) a deed with no flag, done now (a blow, a killing): `from` the circles that saw it, `who` it was done to
//   Regard.anew(R) the town's people whole again: what was done to their bodies is forgotten
//   Regard.of(R, circle) → what it thinks of you, about -10..10
//   Regard.remark(R, key) → { say, shun } what the speaker of script `key` brings up, or null; it counts as said
//   Regard.untold(R, circle) → the deeds it has not heard of, the weightiest first; Regard.tell(R, deed, circle) you tell them one, and it is out; Regard.mine(deed) → your words
//   Regard.told(flags) → what is being said of you at the bar
window.Regard = (() => {
  const CIRCLES = {
    inn: { name: "the inn" }, smithy: { name: "the smithy" }, outfitter: { name: "the outfitter's" }, healer: { name: "the healer's" }, buyer: { name: "the buyer's" },
    hall: { name: "the Hall" }, wardens: { name: "the Wardens" }, crews: { name: "the crews" }, street: { name: "the street" },
  };
  // hours of the town's day (a minute each on your clock)
  const LINKS = [
    // everybody ends up at the bar, and the bar tells everybody
    ["street", "inn", 6], ["smithy", "inn", 8], ["outfitter", "inn", 9], ["healer", "inn", 12], ["buyer", "inn", 9], ["wardens", "inn", 5], ["hall", "inn", 16],
    ["inn", "street", 8], ["inn", "smithy", 14], ["inn", "outfitter", 14], ["inn", "healer", 18], ["inn", "buyer", 14], ["inn", "wardens", 9], ["inn", "crews", 6],
    ["street", "wardens", 4], ["street", "smithy", 10], ["street", "outfitter", 10], ["street", "healer", 14], ["street", "buyer", 10],
    ["wardens", "hall", 8], ["hall", "wardens", 6], ["wardens", "smithy", 12], ["buyer", "crews", 10],
    // (the crews tell the Wardens nothing, and nobody tells the Hall but its own)
    ["crews", "buyer", 12],
  ];
  const PEOPLE = {
    "keeper-inn-rusk": "crews", "keeper-inn-maren": "crews", "keeper-inn-teck": "crews", "keeper-inn-crew": "crews", "keeper-gallery*": "crews",
    "keeper-inn-sergeant": "wardens", "smith-warden": "wardens", "keeper-healer-warden": "wardens", guard: "wardens", "st-guard*": "wardens", "keeper-gate*": "wardens",
    "keeper-healer-clerk": "hall", "keeper-hall*": "hall",
    // (strangers under a roof: what they know is the street's)
    "smith-nerea": "street", "smith-collier": "street", "keeper-outfitter-amaia": "street", "keeper-outfitter-climber": "street",
    "keeper-healer-bette": "street", "keeper-healer-birth": "street", "keeper-healer-light": "street",
    // (these three have their own reasons not to care)
    "keeper-inn-drover": "street", "keeper-inn-pilgrim": "street",
    "keeper-inn-seventh": null, "keeper-inn-booth": null, "keeper-healer-quiet": null,
    "keeper-inn*": "inn", "keeper-smith*": "smithy", "smith-*": "smithy", "keeper-outfitter*": "outfitter", "keeper-healer*": "healer", "keeper-buyer*": "buyer",
    "keeper-usher": null, "thing-*": null, "*": "street",
  };
  const HURT = { inn: -1, street: -1.5, smithy: -1, outfitter: -1.5, healer: -1, buyer: -0.5, hall: -1, wardens: -2 };
  const DEEDS = {
    // blows (Regard.did)
    hurt: { body: true, minds: HURT },
    killed: { body: true, minds: { inn: -4, street: -4, smithy: -3, outfitter: -4, healer: -5, buyer: -2, hall: -3, wardens: -5 } },
    killedwarden: { body: true, minds: { inn: -3, street: -2, smithy: -3, outfitter: -2, healer: -4, buyer: -1, hall: -5, wardens: -8, crews: 1.5 } },
    spared: { body: true, minds: { inn: 0.5, street: 1, healer: 1 } },
    // the inn's stories
    sold: { flag: "sevenSold", from: ["hall"], late: ["inn"], minds: { inn: -4, street: -1.5, hall: 2, healer: -1, crews: -0.5 } },
    named: { flag: "sevenNamed", from: ["inn"], minds: { inn: 3, street: 1.5, hall: -1.5, healer: 1 } },
    page: { flag: "pageCorvin", from: ["inn"], minds: { inn: -1.5, hall: -2, street: 1 } },
    mice: { flag: "pageWenna", from: ["inn"], quiet: true, minds: { inn: 2 }, out: { inn: -4 } },
    ring: { flag: "ringAldis", from: ["inn"], minds: { inn: 2, street: 1 } },
    ringsold: { flag: "ringJoss", from: ["crews"], late: ["inn"], minds: { inn: -1.5, crews: 1.5, street: -1 } },
    raid: { flag: "cellarHask", from: ["wardens"], minds: { wardens: 3, hall: 1.5, crews: -5, buyer: -2, inn: -0.5 } },
    hush: { flag: "cellarQuiet", from: ["crews"], quiet: true, minds: { crews: 2.5 }, out: { crews: -5, wardens: -2, inn: -0.5 } },
    pell: { flag: "pellSpared", from: ["crews"], late: ["inn"], minds: { inn: 1.5, crews: -0.5 } },
    // the other houses'
    parcel: { flag: "parcelDone", from: ["outfitter", "healer"], minds: { outfitter: 1, healer: 1, street: 0.5 } },
    blade: { flag: "smithDone", from: ["smithy"], minds: { smithy: 1.5 } },
    lastbar: { flag: "smithQuit", from: ["smithy"], quiet: true, minds: { smithy: 1 }, out: { smithy: -3 } },
    coat: { flag: "coatTold", from: ["outfitter"], minds: { outfitter: 2.5, street: 1 } },
    strip: { flag: "coatReply", from: ["outfitter"], minds: { outfitter: 3, street: 1.5, inn: 1 } },
    bette: { flag: "tamsinBette", from: ["healer"], minds: { healer: 2, street: 1.5 } },
    fetched: { flag: "tamsinHall", from: ["hall"], late: ["healer"], minds: { healer: -3, street: -1, hall: 2 } },
    rollsafe: { flag: "rollSafe", from: ["healer"], quiet: true, minds: { healer: 3 }, out: { healer: -7, street: -2, outfitter: -2, hall: -3 } },
    rolltold: { flag: "rollTold", from: ["hall"], late: ["healer"], minds: { healer: -5, street: -4, inn: -3, smithy: -2, outfitter: -4, hall: 3 } },
  };
  const LATE = 10; // hours before those a thing was done to find out who did it (`late`)
  const FADE = 96; // hours for half of a deed to be forgotten, but never the last third
  const WARM = 2, COLD = -2, SHUT = -5;

  // what one of a circle says when they have heard. {who}: who it was done to
  const NEWS = {
    hurt: {
      any: "You're the one who raised a hand to {who}. I heard about it.", inn: "I'm told you hit {who}. You'll not do that in here.",
      wardens: "{who} came to us with a bloody nose. I've a good memory for descriptions.", healer: "I've had {who} in, to be sewn up. They told me whose work it was.",
      crews: "Heard you knocked {who} about. In the street? In daylight? Well, we all start somewhere.",
    },
    killed: {
      any: "There's a door on this street with no light behind it, and it's because of you. {who}. Don't come any closer.", inn: "{who} used to drink here. Third stool. You'll excuse me if I don't chat.",
      wardens: "{who} is dead, and I've three people who'll say your face. Walk carefully.", healer: "I couldn't do anything for {who}. I want you to know I tried for an hour.",
      crews: "{who}, was it? Down here we keep that sort of thing up the Tower.", hall: "{who} has been entered. So have you.",
    },
    killedwarden: {
      any: "You killed a Warden. I don't want to have been seen talking to you.", inn: "A Warden's dead. They were in here half the night asking who drinks with you. Nobody does, I said.",
      wardens: "That was a friend of mine you killed. I'm to be polite until I'm told otherwise.", crews: "You did a Warden. We'd stand you a drink, but we'd sooner not be seen standing near you.",
      hall: "The Hall has buried a Warden this week. We are looking into who else.",
    },
    spared: { any: "They say you had somebody on their knees and you let them up. I'd not have thought it, to look at you.", healer: "Somebody walked in here who needn't have been able to. They said you let them. Thank you." },
    sold: { inn: "There was a carriage in the yard. And there was somebody who told it where to come. We've done the sum.", street: "You're in with the good houses, I hear. Told them where their girl was. It must be nice, to be thanked.", hall: "The Vessalys speak well of you. They do not often speak." },
    named: { inn: "She's had two breakfasts. I thought you'd want to know.", street: "Is it right there's a Vessaly eating soup at the inn, in the window? And that you're the one who opened the door?", hall: "You have been free with a name that wasn't yours. The Vessalys have asked us who you are." },
    page: { inn: "You might have said you were going to give it him. That's all. You might have said.", street: "You found that page! We had it read out twice. My aunt fainted, but she's always wanted to.", hall: "The Hall does not discuss the page. The Hall would like to know what else you've picked up." },
    mice: { inn: "Mice, eh. Terrible, the mice." },
    ring: { inn: "That was well done, about the ring. Nobody else would have known where to look for her after.", street: "You brought that poor woman her husband's ring. My sister saw her on the square with her hand shut tight." },
    ringsold: { inn: "I heard what paid Joss's page. I pour for him the same as ever. I just don't look at his hands.", crews: "You've a feel for what a thing's worth. There's not many can look at a ring and see a ring." },
    raid: { wardens: "Forty crates, off one word from you. The captain's asked me how you spell your name.", hall: "The Hall is obliged to you, in the matter of the cellar.", crews: "You. We'd a warm room and a table. My lamp's still down there. Go and stand somewhere else.", buyer: "My supply has dried up. I'm told I've you to thank. I am thanking you very quietly.", inn: "I don't say it was wrong. I say I've had Wardens in my flour." },
    "hush!": { crews: "It was you talked. Over dice! We'd have given you a chair.", wardens: "There's a cellar under the inn, I hear. I also hear there's somebody who knew that, and played dice instead of saying.", inn: "So that's what's under my feet. I've been putting my stool on it." },
    "lastbar!": { smithy: "Somebody's been asking after it. The bar in the cloth. Only three people knew it was there, and I'm two of them." },
    "rollsafe!": { healer: "They read out the children's ages at a dice table. The numbers were right. You were the only one who'd had the numbers.", street: "You've a loose mouth. There's people with little ones on this street.", outfitter: "I'd hoped it wasn't you that said it.", hall: "There is a roll, we understand, that is not correct. And you understood it before we did." },
    hush: { crews: "Here's the one who sees nothing. We like that in a face." },
    pell: { inn: "The boy's in a sulk. Marta gave him the second helping and he ate it in a sulk. Whatever you did, do it again.", crews: "You cost us a light pair of feet. I'm not sore. I'm only saying you did." },
    parcel: { outfitter: "The parcel got where it was going. In this town that's a miracle, and you did it on foot.", healer: "You brought our linen. You'd be surprised how few people carry a thing all the way.", street: "Aren't you the one who runs errands and doesn't open them?" },
    blade: { smithy: "She's cut her own mark, and she's looking at everybody's hands as if they might be good for something. You did that.", inn: "The smithy's girl has finished one of her own. They were ringing the anvil past dark. You were seen going in." },
    lastbar: { smithy: "It's still in its cloth. I sleep better, and I've never asked anyone why." },
    coat: { outfitter: "She's hung it with the others. Nobody's said anything, and the tea's been better. That was you.", street: "You found her boy's coat, at the outfitter's. She was singing on Tuesday. Not well." },
    strip: { outfitter: "He's thirty-eight in the shoulder! She's told everyone who's come in. She's told the cart.", street: "They've had word from him. From up there. In knots! The whole street's been measuring its children.", inn: "They had word at the outfitter's, didn't they? First in nine years. There were people crying into perfectly good ale." },
    bette: { healer: "They sat till it was light. I took the cups in and I took them out again. You fetched her, so I thought I'd say.", street: "You took Bette in to see somebody, and she came out walking like a girl. She won't tell a soul who it was." },
    fetched: { healer: "The clerk went straight up. Straight up, to the right door. He'd never been past the counter. I've been thinking about who has.", street: "They took someone out of the healer's, in a chair, with a cloth over it. Somebody'd told them where. You'd not know about that.", hall: "Your directions were very exact. The lady has been returned." },
    rollsafe: { healer: "The ink's dry. You'd not know it from the rest. You've never been upstairs, have you? No. Good." },
    rolltold: {
      healer: "They've taken the roll. They read it on the step, out loud, with the real ages. There's a mother on every bench in there. I'd go, if I were you.", street: "It was you that told them the children's ages.",
      inn: "There's four families in here tonight who've never drunk in their lives. The roll's been read. You'll know about the roll.", outfitter: "I've had three people in for white cloth this morning. Small sizes. They say you had a word with the Hall.",
      smithy: "My sister's lad is fifteen. He was twelve, till you talked to that clerk.", hall: "The roll is now correct. That is a kindness, whatever you may hear.",
    },
  };
  // once a circle is shut to you: the talk goes no further
  const SHUTS = {
    any: "No.", inn: "Not here. Not a bed, not a bowl. Out you go, and mind the step, I'd hate to have to help you up.", smithy: "We're shut. It's the middle of the day and the fire's lit and we're shut.",
    outfitter: "I've nothing in your size.", healer: "If you're bleeding, sit there. If you're not, there's the door.", buyer: "I am not here. You did not see me.", hall: "The Hall is closed to you. You may write.",
    wardens: "Keep walking. I'd like you to keep walking, and I'd like it if you gave me a reason not to.", crews: "Turn round.", street: "Don't look at them, love. Come on. Come away.",
  };
  // you, owning up
  const MINE = {
    hurt: "I hit {who}.", killed: "I killed {who}.", killedwarden: "I killed a Warden.", spared: "I had someone beaten, and I let them up.", sold: "I told the Vessalys where she was.", named: "I told her who she was.", page: "I gave the scholar the page.",
    ring: "I took a man's ring back to his wife.", ringsold: "I sold a man's ring to clear another man's debt.", raid: "I told the Wardens about the cellar.", hush: "There's a crew in the cellar. I said I'd keep quiet.", pell: "I bought the pot-boy off a rope.", parcel: "I carried a parcel.",
    blade: "I told a girl to finish what she was making.", lastbar: "There's a bar at the smithy, wrapped in a cloth. I put it back.", coat: "I found a dead boy's coat. Only he isn't.", strip: "I brought a mother word from up there.", bette: "I fetched Bette to say goodbye to somebody.",
    fetched: "I told the Hall who was upstairs at the healer's.", rollsafe: "The healer's roll of births is wrong on purpose. I warned her they were coming.", rolltold: "I told the Hall how old the children are.",
  };
  // what is being said of you at the bar, by what the inn has heard (Joss's `me`)
  const SAID = {
    hurt: "That you hit {who}.", killed: "That {who} is dead, and that it was you. They go quiet when they've said it.", killedwarden: "That you killed a Warden. They say that one to the floor.", spared: "That you let somebody up who was on their knees.",
    sold: "That somebody told the Vessalys. They don't say your name. They look at your chair.", named: "That you got the Vessaly girl down the stair in her shoes.", page: "That you gave the scholar his page, and that Wenna's not said a word about it, and that's how you can tell.", mice: "That it was mice.",
    ring: "That you found Orrin's ring, and took it to the right person.", ringsold: "That I've come into money. They don't ask what sort. ... They look at you a bit when they don't ask.", raid: "That it was you had the Wardens in. Half of them would shake your hand and the other half have lost a card game.",
    pell: "That you got Pell off a rope. Pell says it too. He says it differently.", parcel: "That you carry a parcel to the door it's meant for. It's not much. People like it a surprising amount.", blade: "That the smithy's girl has cut her own mark, and you were in there when she did.",
    coat: "That you found the outfitter's boy's coat.", strip: "That there's been word from the outfitter's boy, and you'd a hand in it. They've said that one four times tonight. They like that one.",
    bette: "That old Bette's been seen smiling, and that you walked her there.", fetched: "That somebody told the Hall what was on the healer's top floor.", rolltold: "That the Hall's got the children's right ages, now. And who from. I'd not sit with your back to the room.",
  };

  const create = (saved) => {
    const R = { now: 0, hour: null, deeds: [], said: {} };
    if (saved && typeof saved === "object" && Array.isArray(saved.deeds)) {
      R.now = Number.isFinite(saved.now) ? saved.now : 0;
      R.hour = Number.isFinite(saved.hour) ? saved.hour : null;
      R.deeds = saved.deeds.filter((d) => d && DEEDS[d.id] && Number.isFinite(d.at) && d.knows);
      R.said = saved.said && typeof saved.said === "object" ? saved.said : {};
    }
    return R;
  };
  const save = (R) => ({ now: R.now, hour: R.hour, deeds: R.deeds, said: R.said });

  // when each circle hears of a thing known at `from`: { circle: hours on }
  function spread(start) {
    const at = { ...start }, open = new Set(Object.keys(at));
    while (open.size) {
      let k = null;
      for (const c of open) if (k === null || at[c] < at[k]) k = c;
      open.delete(k);
      for (const [a, b, h] of LINKS) if (a === k && (at[b] === undefined || at[k] + h < at[b])) { at[b] = at[k] + h; open.add(b); }
    }
    return at;
  }
  const MOST = 60; // deeds kept
  function did(R, id, { from = null, who = null } = {}) {
    const d = DEEDS[id];
    if (!d) return null;
    const start = Object.fromEntries((from || d.from || []).map((c) => [c, R.now]));
    for (const c of d.late || []) start[c] = R.now + LATE;
    const deed = { id, at: R.now, knows: d.quiet ? start : spread(start) };
    if (who) deed.who = who;
    R.deeds.push(deed);
    if (R.deeds.length > MOST) { const k = R.deeds.findIndex((o) => DEEDS[o.id].body); R.deeds.splice(k < 0 ? 0 : k, 1); }
    R.dirty = true;
    return deed;
  }
  const heard = (R, circle) => R.deeds.filter((d) => d.knows[circle] !== undefined && d.knows[circle] <= R.now);
  const loose = (R, d, circle) => !!d.loose && d.loose[circle] !== undefined && d.loose[circle] <= R.now && !!DEEDS[d.id].out;
  const faded = (R, d) => 1 / 3 + (2 / 3) * Math.pow(0.5, (R.now - d.at) / FADE);
  // (a thing done over and over is not each time as much again)
  function of(R, circle) {
    const n = {};
    let sum = 0;
    for (const d of heard(R, circle)) {
      const w = ((DEEDS[d.id].minds || {})[circle] || 0) + (loose(R, d, circle) ? (DEEDS[d.id].out || {})[circle] || 0 : 0);
      n[d.id] = (n[d.id] || 0) + 1;
      sum += (w * faded(R, d)) / Math.sqrt(n[d.id]);
    }
    return Math.max(-10, Math.min(10, sum));
  }
  const OWN = /^(warm|cold|shut|knows)-/;
  function mark(R, flags) {
    const on = {};
    for (const c of Object.keys(CIRCLES)) {
      const v = of(R, c);
      if (v >= WARM) on[`warm-${c}`] = true;
      if (v <= COLD) on[`cold-${c}`] = true;
      if (v <= SHUT) on[`shut-${c}`] = true;
      for (const d of heard(R, c)) on[`knows-${c}`] = on[`knows-${c}-${d.id}`] = d.who || true;
    }
    for (const k of Object.keys(flags)) if (OWN.test(k) && !on[k]) delete flags[k];
    Object.assign(flags, on);
  }
  function step(R, flags, hour) {
    if (Number.isFinite(hour)) {
      if (R.hour !== null) {
        const on = (((hour - R.hour) % 24) + 24) % 24;
        if (on <= 20) R.now += on; // (more than 20 h on is the clock set back)
      }
      R.hour = hour;
    }
    for (const id of Object.keys(DEEDS)) if (DEEDS[id].flag && flags[DEEDS[id].flag] && !R.deeds.some((d) => d.id === id)) did(R, id);
    // (what they think moves slowly: worked out again each tenth of an hour)
    const tick = Math.floor(R.now * 10);
    if (R.dirty || R.tick !== tick) { R.dirty = false; R.tick = tick; mark(R, flags); }
  }
  const total = (d) => Object.values(DEEDS[d.id].minds || {}).reduce((a, v) => a + Math.abs(v), 0);
  const untold = (R, circle) => R.deeds.filter((d) => MINE[d.id] && !(d.knows[circle] <= R.now)).sort((a, b) => total(b) - total(a));
  function tell(R, deed, circle) {
    const out = spread({ [circle]: R.now });
    for (const c of Object.keys(out)) if (!(deed.knows[c] <= out[c])) deed.knows[c] = out[c];
    deed.loose = out;
    R.dirty = true;
  }
  function anew(R) {
    R.deeds = R.deeds.filter((d) => !DEEDS[d.id].body);
    R.dirty = true;
  }

  // the circle a talk's speaker is of: its own key, or the longest beginning of it that is listed
  function circleOf(key) {
    if (PEOPLE[key] !== undefined) return PEOPLE[key];
    let best = null;
    for (const k of Object.keys(PEOPLE)) if (k.endsWith("*") && key.startsWith(k.slice(0, -1)) && (best === null || k.length > best.length)) best = k;
    return best === null ? null : PEOPLE[best];
  }
  const mineOf = (deed) => put(MINE[deed.id], deed.who);
  const put = (text, who) => { const t = text.replace(/\{who\}/g, who || "someone"); return t[0].toUpperCase() + t.slice(1); };
  const NEWS_FOR = 72; // hours a thing is still worth bringing up
  function remark(R, key) {
    const c = circleOf(key);
    if (!c) return null;
    const known = heard(R, c), key2 = (d) => (loose(R, d, c) && NEWS[`${d.id}!`] ? `${d.id}!` : d.id), since = (d) => (key2(d) === d.id ? d.knows[c] : d.loose[c]), weight = (d) => Math.abs((DEEDS[d.id].minds || {})[c] || 0);
    const lines = (d) => NEWS[key2(d)] && (NEWS[key2(d)][c] || (weight(d) > 0 ? NEWS[key2(d)].any : null));
    const told = R.said[key] || (R.said[key] = []), tag = (d) => `${key2(d)}@${Math.round(d.at)}`;
    // (one voice in a house says it, not the whole house one after another)
    const voiced = (d) => Object.keys(R.said).filter((k) => circleOf(k) === c && R.said[k].includes(tag(d))).length;
    const d = known.filter((o) => lines(o) && !told.includes(tag(o)) && R.now - since(o) < NEWS_FOR && voiced(o) < 2).sort((a, b) => weight(b) - weight(a) || b.at - a.at)[0];
    const shun = of(R, c) <= SHUT;
    if (d) { told.push(tag(d)); if (told.length > 30) told.shift(); }
    if (shun) return { say: d ? `${put(lines(d), d.who)} ${SHUTS[c] || SHUTS.any}` : SHUTS[c] || SHUTS.any, shun: true };
    return d ? { say: put(lines(d), d.who), shun: false } : null;
  }
  function told(flags) {
    const ids = Object.keys(SAID).filter((id) => flags[`knows-inn-${id}`]).sort((a, b) => Math.abs((DEEDS[b].minds || {}).inn || 0) - Math.abs((DEEDS[a].minds || {}).inn || 0)).slice(0, 3);
    if (!ids.length) return "Nothing. You're the one by the fire who asks what they're saying. Give it time.";
    const end = flags["shut-inn"] ? "" : flags["cold-inn"] ? " I'd drink up, if I were you." : flags["warm-inn"] ? " You could do worse. Most people in here have." : "";
    return ids.map((id) => put(SAID[id], flags[`knows-inn-${id}`] === true ? null : flags[`knows-inn-${id}`])).join(" ") + end;
  }

  function add({ circles = {}, links = [], people = {}, deeds = {}, news = {}, said = {}, mine = {} }) {
    Object.assign(CIRCLES, circles); LINKS.push(...links); Object.assign(PEOPLE, people); Object.assign(DEEDS, deeds); Object.assign(SAID, said); Object.assign(MINE, mine);
    for (const k of Object.keys(news)) NEWS[k] = { ...NEWS[k], ...news[k] };
  }
  return { create, save, step, did, anew, of, remark, told, untold, tell, mine: mineOf, circleOf, spread, add, CIRCLES, LINKS, DEEDS, NEWS, SAID, MINE, SHUTS };
})();
