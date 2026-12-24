// The buyer's on Hall Square, the old weigh house (tools/tower-buyer.py):
// its rooms, its people with their days (house.js), what they say (talk.js)
// and what there is to look at and overhear (tale.js).
//
// Its stories. **The note**: a gentleman pays Tull for crests, by a boy with
// a sealed note; the notes list things before they have come down the
// stair. Today's has a belt buckle on it with the shop's scales: Tull's son
// Unai is up the Tower, wearing it. Tell Tull (buyNoteTold), keep it from
// him (buyNoteKept), or have Edurne cut a second buckle to send in its place
// (buyNoteForged); the next morning shows which (`...Day`, tale.js). **The
// names**: Edurne takes the names off what has come down, so it will sell,
// and hangs each on a strip of paper in the attic. Garazi, who comes every
// day to see her husband's pawned coat, has his up there. Tell her
// (buyNamesTold) or leave it (buyNamesKept). What was done gets about the
// town (regard.js).
//
// Weights are in beans, as cacao was counted, by the old twenties: tzon is
// Nahuatl's tzontli, four hundred ("a head of hair"), pohual its pohualli,
// twenty ("a count"), worn down on the town's tongues. The board and the
// weights are in the Maya's bars and dots.
(() => {
  const G = 0.15, F1 = 4.35, F2 = 7.85, F3 = 11.2, SQ = 0.16; // the floors, the square's paving (m)
  const M1 = 2.25, M2 = 6.1, M3 = 9.5; // halfway up each flight (m)
  const N = {
    // the square before it, the lane beside, the yard behind
    sqS: [-13.4, SQ, 200], sq: [-13.4, SQ, 210.5], step: [-15.6, SQ, 212.85],
    lane: [-38.6, 0, 224.2], gate: [-30.6, 0, 224], yard: [-30.6, 0.03, 220.2], yardM: [-28.7, 0.03, 220.1], yardS: [-28.5, 0.03, 217.4], back: [-28.0, 0.1, 219.25],
    // the weighing hall
    in: [-17.75, G, 212.85], mid: [-19.8, G, 212.8], ask: [-21.35, G, 212.8], south: [-20.95, G, 210.3], board: [-20.9, G, 209.2], benchE: [-18.6, G, 209.2], wayS: [-23.0, G, 209.55], behindS: [-23.1, G, 210.4], behind: [-23.05, G, 212.7], behindN: [-22.98, G, 214.3], behindE: [-22.98, G, 215.65],
    north: [-20.9, G, 215.4], fire: [-20.9, G, 216.15], fireE: [-18.6, G, 216.35], wayN: [-22.15, G, 215.65], fireW: [-21.95, G, 216.15], assayO: [-23.36, G, 215.75], assayD: [-23.45, G, 216.6],
    // the strong room, the assay room, the packing passage
    strong: [-24.75, G, 209.55], strongM: [-25.7, G, 210.4], assay: [-24.7, G, 216.6], assayM: [-25.5, G, 215.1],
    pack: [-18.45, G, 218.3], packM: [-20.8, G, 219.3], packW: [-24.6, G, 219.25], packD: [-26.4, G, 219.25], footO: [-25.8, G, 219.6], foot: [-25.75, G, 220.95],
    // the first floor
    up1: [-22.2, M1, 220.95], top1: [-18.6, F1, 220.95], kitE: [-17.4, F1, 219.98], kitL: [-18.58, F1, 219.92], kit: [-19.5, F1, 219.9], kitM: [-20.2, F1, 219.2], kitO: [-19.4, F1, 217.95], kitD: [-18.45, F1, 217.84], kitW: [-24.6, F1, 219.2], foot1O: [-25.8, F1, 219.6], foot1: [-25.75, F1, 220.95],
    galN: [-18.45, F1, 216.6], galNE: [-17.65, F1, 216.3], galNW: [-22.6, F1, 216.4], galE: [-17.65, F1, 213.0], galS: [-17.75, F1, 209.4], galSW: [-22.6, F1, 209.3], galW: [-22.6, F1, 212.9],
    pledgeO: [-23.5, F1, 210.55], cutO: [-23.5, F1, 215.15], pledge: [-24.75, F1, 210.55], pledgeM: [-25.7, F1, 210.5], cut: [-24.75, F1, 215.15], cutM: [-25.5, F1, 214.8],
    // the second
    up2: [-22.6, M2, 220.95], top2: [-19.65, F2, 220.95], hall2: [-19.65, F2, 219.4], hall2D: [-18.45, F2, 218.2], hall2W: [-24.6, F2, 219.3], foot2O: [-25.8, F2, 219.6], foot2: [-25.75, F2, 220.95],
    lookN: [-18.45, F2, 216.2], lookNE: [-17.88, F2, 216.2], lookNW: [-22.6, F2, 216.1], lookE: [-17.88, F2, 213.0], lookS: [-17.9, F2, 209.4], lookSW: [-22.6, F2, 209.4], lookW: [-22.6, F2, 212.2],
    tullO: [-23.5, F2, 210.55], unaiO: [-23.5, F2, 215.15], tull: [-24.75, F2, 210.55], tullM: [-25.5, F2, 210.4], unai: [-24.75, F2, 215.15], unaiM: [-25.4, F2, 214.9],
    // the attic
    up3: [-22.6, M3, 220.95], top3: [-19.95, F3, 220.95], att: [-19.95, F3, 219.4], attW: [-23.0, F3, 218.2], attM: [-23.6, F3, 215.0], attS: [-22.9, F3, 211.2], attE: [-18.0, F3, 218.2],
  };
  const WAYS = [
    ["quayM", "sqS"], ["sqS", "sq"], ["sq", "step"], ["lane", "gate"], ["gate", "yard"], ["yard", "yardM"], ["yardM", "yardS"], ["yardM", "back"], ["back", "packD", "yard"],
    ["step", "in", "front"], ["in", "mid"], ["mid", "ask"], ["ask", "south"], ["south", "board"], ["board", "benchE"], ["board", "wayS"], ["wayS", "behindS"], ["behindS", "behind"], ["behind", "behindN"], ["behindN", "behindE"], ["behindE", "wayN"], ["behindE", "assayO"], ["assayO", "assayD"],
    ["ask", "north"], ["north", "fire"], ["fire", "fireE"], ["fire", "fireW"], ["fireW", "wayN"], ["wayS", "strong", "strong"], ["strong", "strongM"], ["assayD", "assay", "assay"], ["assay", "assayM"],
    ["fireE", "pack", "stairs"], ["pack", "packM"], ["packM", "packW"], ["packW", "packD"], ["packD", "footO"], ["packW", "footO"], ["footO", "foot"],
    ["foot", "up1"], ["up1", "top1"], ["top1", "kitL"], ["kitL", "kitE"], ["kitL", "kit"], ["kit", "kitM"], ["kitM", "kitO"], ["kitO", "kitD"], ["kitM", "kitW"], ["kitW", "foot1O"], ["foot1O", "foot1"], ["kitD", "galN", "kitchen"],
    ["galN", "galNE"], ["galNE", "galE"], ["galE", "galS"], ["galS", "galSW"], ["galSW", "galW"], ["galW", "galNW"], ["galNW", "galN"], ["galSW", "pledgeO"], ["galW", "pledgeO"], ["pledgeO", "pledge", "pledges"], ["pledge", "pledgeM"], ["galNW", "cutO"], ["galW", "cutO"], ["cutO", "cut", "edurne"], ["cut", "cutM"],
    ["foot1", "up2"], ["up2", "top2"], ["top2", "hall2"], ["hall2", "hall2D"], ["hall2", "hall2W"], ["hall2W", "foot2O"], ["foot2O", "foot2"], ["hall2D", "lookN", "passage"], ["lookN", "lookNE"], ["lookNE", "lookE"], ["lookE", "lookS"], ["lookS", "lookSW"], ["lookSW", "lookW"], ["lookW", "lookNW"], ["lookNW", "lookN"],
    ["lookSW", "tullO"], ["lookW", "tullO"], ["tullO", "tull", "tull"], ["tull", "tullM"], ["lookNW", "unaiO"], ["unaiO", "unai", "unai"], ["unai", "unaiM"],
    ["foot2", "up3"], ["up3", "top3"], ["top3", "att"], ["att", "attW"], ["attW", "attM"], ["attM", "attS"], ["att", "attE"],
  ];
  const N_ = -Math.PI, S_ = 0, E_ = -Math.PI / 2, W_ = Math.PI / 2; // facing +z, -z, +x, -x
  const SPOTS = {
    // the square's side
    buyOut: ["step", -16.08, SQ, 209.75, E_, "sit"], buyOut2: ["step", -16.08, SQ, 210.5, E_, "sit"], buyBills: ["step", -15.7, SQ, 217.9, W_, "stand"], buyGlass: ["step", -15.75, SQ, 211.25, W_, "stand"],
    // the hall
    buyCounter: ["behind", -23.0, G, 212.6, E_, "stand"], buyWrite: ["behindN", -23.0, G, 213.75, E_, "reckon"], buyAsk: ["ask", -21.5, G, 212.55, W_, "stand"], buyAsk2: ["ask", -21.5, G, 213.35, W_, "stand"],
    buyPan: ["ask", -21.05, G, 213.9, E_, "weigh"], buyPrices: ["board", -20.6, G, 209.15, S_, "look"], buyWeights: ["benchE", -18.95, G, 209.3, N_, "tend"],
    buyBench: ["benchE", -19.0, G, 208.5, N_, "sit"], buyBench2: ["benchE", -17.95, G, 208.5, N_, "sit"], buySettle: ["fire", -19.55, G, 217.0, S_, "sit"], buyWarm: ["fire", -21.25, G, 216.15, N_, "warm"], buyWait: ["wayN", -22.7, G, 216.45, E_, "sit"],
    // the back rooms
    buyScale: ["assayM", -24.85, G, 214.2, S_, "tend2"], buyFurnace: ["assayM", -25.75, G, 214.05, W_, "tend"], buyHatch: ["assayM", -25.95, G, 215.85, W_, "stand"], buyStrong: ["strongM", -26.2, G, 210.6, W_, "look"],
    buyPaper: ["pack", -18.2, G, 219.3, E_, "tend"], buyStraw: ["packM", -24.3, G, 218.75, S_, "tend"],
    // the yard
    buyCart: ["yardS", -29.15, 0.03, 217.6, W_, "tend"], buyHeads: ["yard", -32.1, 0.03, 219.9, W_, "stand"], buyNight: ["yardS", -28.05, 0.03, 216.15, E_, "stand"], buyGate: ["yard", -29.1, 0.03, 220.9, W_, "stand"], buyAway: ["lane", -38.6, 0, 224.2, 0, "away"], // (down the lane)
    // the first floor
    buyArms: ["galW", -23.0, F1, 212.9, W_, "stand"], buyShelf: ["galS", -20.2, F1, 209.1, S_, "tend"], buyRail: ["galE", -17.85, F1, 212.4, W_, "lean"],
    buyDesk: ["pledge", -24.95, F1, 209.3, E_, "sit"], buyCoat: ["pledgeM", -26.05, F1, 211.4, W_, "touch"],
    buyGrave: ["cutM", -25.95, F1, 215.95, W_, "grave"], buyCot: ["cut", -26.6, F1, 213.68, E_, "lie"],
    buyTable: ["kitM", -18.7, F1, 218.65, E_, "sit"], buyTable2: ["kitE", -17.32, F1, 218.5, W_, "sit"], buyTable3: ["kitE", -17.32, F1, 219.3, W_, "sit"], buyEmpty: ["kitM", -18.7, F1, 219.25, E_, "sit"], buyCook: ["kitM", -21.1, F1, 218.55, S_, "tend"],
    // the second
    buyChair: ["lookW", -23.4, F2, 212.85, E_, "sit"], buyDust: ["lookSW", -21.4, F2, 209.15, S_, "touch"], buyBrood: ["lookE", -17.95, F2, 212.3, W_, "lean"],
    buyBed: ["tullM", -26.35, F2, 212.55, S_, "lie"], buyUnaiSit: ["unaiM", -25.95, F2, 215.85, W_, "sit"], buyUnaiBed: ["unaiM", -26.35, F2, 213.4, N_, "lie"], buyItzal: ["hall2", -17.3, F2, 221.03, W_, "lie"],
    // the attic
    buyHang: ["attS", -23.15, F3, 211.05, W_, "hang"], buyPaste: ["attM", -25.2, F3, 214.9, W_, "tend2"], buyRead: ["attE", -17.75, F3, 217.0, S_, "sit"], buyNames: ["attS", -22.6, F3, 209.6, W_, "touch"], buyNames2: ["attS", -24.3, F3, 212.6, W_, "touch"],
  };
  // ---- how they work (house.js `poses`: degrees over a standing body)
  const POSES = {
    reckon(set, arm, t, i) { const s = Math.sin(t * 3 + i) * (Math.sin(t * 0.5 + i) > -0.3 ? 1 : 0); set("torso", 1, 18); set("head", 1, 16); arm("left", 42, 12, 52); arm("right", 46 + 2 * s, 2 + 4 * s, 56); },
    weigh(set, arm, t, i) { const a = Math.max(0, Math.sin(t * 0.7 + i)); set("torso", 1, 10 + 16 * a); set("head", 1, 10); arm("right", 40 + 20 * a, 6, 40 - 26 * a); arm("left", 30, 10, 50); },
    look(set, arm) { arm("right", 34, 6, 96); arm("left", 26, -4, 88); set("head", 1, -10); },
    touch(set, arm, t, i) { arm("right", 78 + 5 * Math.sin(t * 0.4 + i), 4, 30); arm("left", 4, 5, 10); },
    tend(set, arm, t, i) { arm("right", 48 + 8 * Math.sin(t * 1.3 + i), 6 + 5 * Math.sin(t * 0.7 + i), 40); arm("left", 44 + 6 * Math.sin(t * 1.1 + i * 2), 8, 46); set("torso", 1, 14); set("head", 1, 10); },
    tend2(set, arm, t, i, chair) { arm("right", 46 + 8 * Math.sin(t * 1.1 + i), 4, 52); arm("left", 42 + 5 * Math.sin(t * 0.8 + i), 8, 56); set("torso", 1, 10); set("head", 1, 16); return chair(); },
    grave(set, arm, t, i, chair) { const s = Math.sin(t * 6 + i) * (Math.sin(t * 0.6 + i) > -0.4 ? 1 : 0); set("torso", 1, 22); set("head", 1, 24); arm("left", 44, 6, 72); arm("right", 46 + 2 * s, 0, 70 + 4 * s); return chair(); },
    warm(set, arm) { for (const side of ["left", "right"]) arm(side, 52, 6, 30); },
    lean(set, arm) { set("torso", 1, 18); set("head", 1, 18); arm("left", 44, 12, 52); arm("right", 44, 12, 52); },
    hang(set, arm, t, i) { const a = Math.max(0, Math.sin(t * 0.6 + i)); set("head", 1, -22 * a); arm("left", 60 + 90 * a, 6, 40 - 26 * a); arm("right", 60 + 96 * a, 6, 40 - 26 * a); },
  };

  // ---- the people. Somebody is up at every hour: things come down at every hour
  const CAST = [
    { name: "keeper-buyer", form: 0, outfit: "chiton", dye: "murrey", trim: "weld", kit: "dyed",
      day: [[0.4, "buyBed"], [6.4, "buyTable"], [7, "buyCounter"], [12.2, "buyTable"], [13, "buyCounter"], [17, "buyScale"], [18, "buyCounter"], [20.4, "buyTable"], [21.2, "buyChair"], [23, "buyRead"]],
      turns: [["buyNoteToldDay", [[0.4, "buyBed"], [6.4, "buyTable"], [7, "buyCounter"], [9, "buyTable"], [10.2, "buyCounter"], [16, "buyBrood"], [17, "buyCounter"], [20.4, "buyTable"], [21.2, "buyChair"], [23, "buyBed"]]],
        ["buyNoteKeptDay", [[0, "buyUnaiSit"], [6.6, "buyCounter"], [12.2, "buyUnaiSit"], [13, "buyCounter"], [18, "buyOut"], [20, "buyUnaiSit"]]]] },
    { name: "keeper-buyer-edurne", form: 1, outfit: "nomad", dye: "black", trim: "linen", kit: "dyed",
      day: [[0.7, "buyHang"], [2.2, "buyPaste"], [3.6, "buyGrave"], [5.6, "buyCot"], [13.2, "buyTable3"], [14, "buyGrave"], [20.4, "buyTable3"], [21.2, "buyGrave"]],
      turns: [["buyNamesToldDay", [[0.7, "buyHang"], [2.2, "buyPaste"], [5.6, "buyCot"], [9, "buyNames2"], [12.2, "buyTable3"], [13, "buyNames2"], [18, "buyPaste"], [20.4, "buyTable3"], [21.2, "buyPaste"]]]] },
    { name: "keeper-buyer-itzal", form: 1, outfit: "peasant", dye: "weld", trim: "madder", kit: "dyed",
      day: [[0, "buyItzal"], [6.4, "buyTable2"], [7.1, "buyPan"], [10, "buyPaper"], [12.2, "buyTable2"], [13, "buyPan"], [15.2, "buyDesk"], [17.2, "buyWrite"], [19, "buyDust"], [20.4, "buyTable2"], [21.2, "buyRail"], [22.2, "buyItzal"]] },
    { name: "keeper-buyer-eneko", form: 0, outfit: "peasant", dye: "russet", trim: "black", kit: "dyed", prop: { kind: "sack", at: ["stand"] },
      day: [[0, "buyHatch"], [5, "buyCart"], [7, "buyCook"], [8, "buyAway"], [17.2, "buyStraw"], [19, "buyHeads"], [20.3, "buyWarm"], [21.4, "buyHatch"]] },
    { name: "keeper-buyer-peio", form: 0, outfit: "peasant", dye: "black", trim: "madder", kit: "dyed", day: [[0, "goneE"], [8.6, "buyAsk2"], [10.8, "buyBench"], [12.4, "goneE"], [15, "buyBench"], [17, "goneE"]] },
    { name: "keeper-buyer-garazi", form: 1, outfit: "chiton", dye: "green", trim: "linen", kit: "dyed", day: [[0, "gone"], [14.6, "buyCoat"], [17.2, "buySettle"], [18, "gone"]],
      turns: [["buyNamesToldDay", [[0, "gone"], [7.4, "buyNames"], [11.6, "buySettle"], [12.6, "gone"], [15.4, "buyNames"], [17.4, "gone"]]]] },
    // home from the Tower, if he was sent for
    { name: "keeper-buyer-unai", form: 0, outfit: "peasant", dye: "woad", trim: "weld", kit: "light", day: [[0, "goneS"]],
      turns: [["buyNoteToldDay", [[0, "buyUnaiBed"], [9, "buyEmpty"], [10.2, "buyOut"], [12.2, "buyEmpty"], [13, "buyUnaiSit"], [16, "buyCart"], [18, "buyArms"], [20.4, "buyEmpty"], [21.4, "buyUnaiSit"], [23.4, "buyUnaiBed"]]]] },
    { name: "keeper-buyer-oihan", form: 0, outfit: "nomad", dye: "green", trim: "russet", kit: "light", day: [[0, "goneS"], [8.6, "buyGlass"], [9.6, "buyAsk"], [11, "buyWarm"], [12.4, "buyOut2"], [14, "goneS"]] },
    // the Hall's man, who tries the weights
    { name: "keeper-buyer-assizer", form: 0, outfit: "chiton", dye: "linen", trim: "black", kit: "dyed", day: [[0, "gone"], [13.2, "buyWeights"], [14.2, "buyAsk2"], [15, "gone"]] },
    // those who come and go
    { day: [[0, "goneE"], [7.6, "buyAsk2"], [8.6, "buyPrices"], [9.2, "goneE"], [18.2, "buyAsk2"], [19.2, "goneE"]], form: 1, outfit: "peasant", dye: "madder" },
    { day: [[0, "gone"], [11, "buyArms"], [12, "buyAsk2"], [12.8, "gone"]], outfit: "nomad", dye: "murrey" },
    { day: [[0, "gone"], [14, "buyGlass"], [14.8, "buyPrices"], [15.6, "buyAsk"], [16.4, "gone"]], form: 1, outfit: "chiton", dye: "woad" },
    { day: [[0, "goneS"], [16.6, "buyAsk"], [17.6, "buyWait"], [18.6, "goneS"]], outfit: "druid" },
    { day: [[0, "gone"], [10.4, "buyBills"], [11.4, "gone"], [19.4, "buyBills"], [20.4, "gone"]], outfit: "peasant", dye: "linen" },
    // at the night hatch, a sack on the shoulder and no name given
    { name: "keeper-buyer-hatch", form: 1, outfit: "nomad", dye: "black", trim: "black", kit: "dyed", prop: "sack", day: [[0, "buyAway"], [0.6, "buyNight"], [2.4, "buyAway"]], turns: [["cellarHaskDay", [[0, "buyAway"]]]] },
    // the morning after Garazi is told: who has heard there is a wall of them
    ...[["buyNames", "peasant", "russet", 1, 12.4], ["buyWait", "chiton", "linen", 0, 9.5], ["buyBench2", "peasant", "black", 1, 9], ["buyOut2", "nomad", "woad", 0, 14.4]].map(([spot, outfit, dye, form, h]) => (
      { day: [[0, "goneE"]], outfit, dye, form, turns: [["buyNamesToldDay", [[0, "goneE"], [h, spot], [h + 2.6, "goneE"]]]] })),
  ];
  // Whether feet `p` (m) are in the house or its yard
  const inside = (p) => p[1] > -1 && p[1] < 14 && ((p[0] > -27.6 && p[0] < -16.4 && p[2] > 207.9 && p[2] < 222.1) || (p[0] > -33.9 && p[0] <= -27.6 && p[2] > 214.8 && p[2] < 222.1));
  window.House.add({ id: "buyer", needs: "hearth-buyer", doors: "door-buyer-", leaves: { front: ["front-half"] }, inside, nodes: N, ways: WAYS, spots: SPOTS, cast: CAST, poses: POSES, rests: ["reckon", "grave"] });

  // ---- what they say
  const BYE = window.Talk.BYE, CLOSE = { say: "Leave it.", end: true };
  const DONE = ["buyNoteTold", "buyNoteKept", "buyNoteForged"], NAMED = ["buyNamesTold", "buyNamesKept"];
  const said = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  // grams (a bean's weight each) in the town's old count
  function count(g) {
    const n = Math.max(0, Math.round(g)), big = Math.floor(n / 8000), tzon = Math.floor(n / 400) % 20, pohual = Math.floor(n / 20) % 20, one = n % 20;
    const parts = [[big, big === 1 ? "sack" : "sacks"], [tzon, "tzon"], [pohual, "pohual"], [one, ""]].filter(([k]) => k).map(([k, w]) => `${said[k] || k}${w ? ` ${w}` : ""}`);
    if (!parts.length) return "Nothing";
    const s = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
    return s[0].toUpperCase() + s.slice(1);
  }
  // what Tull makes of a thing by what most of it is (Weapons' materials)
  const STUFF = {
    steel: "Honest steel, and somebody's been fond of it. I'd not lose money on it.",
    iron: "Iron. It's never been anything but iron and it's not ashamed of it. I'd sell it to a farmer.",
    bronze: "Bronze. Look how it's kept its edge. We couldn't pour this today. I don't mean the shop couldn't. I mean anybody.",
    obsidian: "Black glass. That'll cut a word in half. It's worth a good deal till the day you drop it.",
    wood: "Wood, mostly. Don't pull that face, I've a shelf of saints that are wood, mostly.",
    leather: "Leather. It was a beast and then it was a day's work. It weighs less than either.",
    stone: "Stone. I could get you that from outside.",
    polymer: "I don't know what that is. Nobody knows what that is. It isn't horn and it isn't wood, it doesn't rot, and they come down by the armful.",
  };
  const LENT = "But I don't buy what a hand's still round, and yours hasn't let go since you came in. Keep it. You look like you'll want it.";
  function appraise(flags) {
    const h = flags.mindHand;
    if (!h) return "You've nothing in your hands. I can weigh you, if you like, the big pans will take it. People don't care for the answer.";
    const what = `${/^[aeiou]/.test(h.name) ? "An" : "A"} ${h.name}`;
    const worth = h.gun ? "Now that never went up a stair. That's come down one. New as an egg, and I'd put it older than the Hall. Keep your finger off that part, please." : STUFF[h.stuff] || "I've seen better and I've sold worse.";
    return `${what}. Let's have it, by the strap, gently. ... ${count(h.grams)}, in beans. ${worth} ${LENT}`;
  }

  window.Talk.add({
    "keeper-buyer": {
      name: "Tull, who buys things",
      start: "hi",
      nodes: {
        hi: { say: "Bring it down, I'll weigh it. Bronze, glass, anything with a crest on it. Especially anything with a crest on it.", when: [
          ["buyNoteToldDay", "He's upstairs, asleep in his boots. He called me nine things on the way in and I've written them all down, I'm that pleased. What have you brought me?"],
          ["buyNoteKeptDay", "There was a box on the counter when I came down. No knock. The purse with it is the fattest I've had. I've not counted it. Would you like to see what's in the box? It's a buckle."],
          ["buyNoteForgedDay", "The buckle's come back. Wrapped up nicely, and a line with it. 'Not this one. I can wait.' ... So he's alive, isn't he? You'd not wait for a thing that was already lying there."],
          ["buyNamesToldDay", "There's a line of people on my stair, and not one of them's buying. She's told me to say good morning to each of them. By name, she says. What is it, then?"],
          ["cellarHaskDay", "Quiet at the hatch, nights, since the Wardens went through the inn. I've had nothing in since but a kettle. I expect you'd not know anything about that. Well, what have you got?"],
        ], choices: [
          { say: "What would you give me for this?", to: "weigh" },
          { say: "Why the crests?", to: "crest", unless: "buyNoteToldDay" },
          { say: "There's a buckle on that list. With your scales on it.", to: "told", if: ["buyNote", "buyBuckle"], unless: DONE },
          { say: "Do you know what she keeps in your attic?", to: "attic", if: "buyNames", unless: "buyAtticSaid" },
          { say: "What's worth the most?", to: "most" },
          { say: "Tell me about this house.", to: "house" },
          { say: "You've a son?", to: "son", if: "buySon", unless: DONE },
          BYE ] },
        weigh: { say: appraise, choices: [
          { say: "In beans?", to: "beans" },
          { say: "Something else.", to: "hi" },
          BYE ] },
        beans: { say: "You can't clip a bean. You can clip a coin, you can shave a bar, but a bean's a bean, and if it's hollow it floats. Twenty to a pohual, twenty of those to a tzon. That's 'a head of hair', my gran said. As many as there are hairs. She'd not seen my head.", set: "buyCount", choices: [
          { say: "And the bars and dots on the board?", to: "bars" },
          { say: "Something else.", to: "hi" } ] },
        bars: { say: "A dot's one, a bar's five, a shell's nothing at all. When you get to twenty you go up a step, and each step's worth twenty of the one it's standing on. Whoever built this town could count higher than they needed to. It's usually a bad sign.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        crest: { say: "There's a gentleman pays well for them. Never comes himself. Sends a boy with a sealed note and a full purse. I don't open the note.", choices: [
          { say: "Then how do you know what he wants?", to: "how" },
          { say: "Who is he?", to: "who" },
          BYE ] },
        who: { say: "If I knew, I'd charge him more. Bring me crests.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        how: { say: "I don't need to. I set the note there, by the bell. I buy what comes in. End of the week the boy takes a crate away, and there's never been a thing in it sent back. Not once, in eleven years. I used to think I'd a good eye.", set: "buyNoteSeen", choices: [
          { say: "You've never been tempted?", to: "once" },
          { say: "Something else.", to: "hi" } ] },
        once: { say: "Once. The spring my wife went up. It said: one comb, bone, nine teeth. I thought, well, there's a hundred of those. It came down on the Thursday. The note had been on my counter since the Monday. ... I don't open the note.", set: "buyComb", choices: [
          { say: "And you go on taking his money.", to: "money" },
          { say: "I'm sorry.", to: "sorry", calm: 0.1 } ] },
        money: { say: "I thought, if I stop, it'll go to somebody else's counter, and I won't be there. At least here it's me that gets the box open. It's not a good reason. It's only the one I've got.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        sorry: { say: "It's in the back, on a nail. He paid me triple to let it go and I said it had never come in. That's the only thing I ever kept off him. I don't think he minded. I think he laughed.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        most: { say: "Things nobody's touched in a thousand years and that still look new. You'd be amazed how much of that comes down the stair. Gives me the shivers, honestly. Pays well, though. They're on the top landing, go up and be uneasy at them. No charge.", choices: [
          { say: "Why do they look new?", to: "new" },
          { say: "Something else.", to: "hi" } ] },
        new: { say: "I'll tell you what bothers me. I weigh everything, twice, a month apart. It's habit. Those come out a bean heavier. Every one. As if they were still being made.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        house: { say: "It's the weigh house. It was here before there was a square to put it on. Everything that came over the canal went in those pans: corn, salt, a bell or two, the odd bridegroom. Now it's only what comes down. The beam's the old one. It's never been wrong and it's never been still.", choices: [
          { say: "What are the sticks wrapped in paper?", to: "staves" },
          { say: "Who else lives here?", to: "folk" },
          { say: "Something else.", to: "hi" } ] },
        staves: { say: "They're traders' walking staves. The old long-road traders, they'd tie them in a bundle at night and wrap them up and set a dish of food down, and one of them would sit up with it. The one on my roof with the nose is the one they were sitting up for. I'm not a believer. I do the dish, though.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        folk: { say: "Itzal, on the pans. She was left here on pledge, and nobody came back with the ticket, so she runs the place. Edurne upstairs, who cleans things. Eneko on the hatch, nights. And there's my boy's room. He's up, at the moment.", set: "buySon", choices: [
          { say: "Your boy's up the Tower?", to: "son", unless: DONE },
          { say: "What does she clean off them?", to: "clean" },
          { say: "Something else.", to: "hi" } ] },
        clean: { say: "Names, mostly. People will buy a dead man's knife. They won't buy Joanes's knife. She takes it off so you'd never know it was there, and I've never asked what she does with it. ... I've never asked her.", set: "buyClean", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        son: { say: "Unai. Nineteen. He said, you've sat all your life at the bottom of a stair, weighing what other people found. So he's gone to find it. He's got the shop on his belt, brass, a pair of scales. I had it made so they'd know where to bring... so he'd not forget where he lives.", set: "buyBuckle", choices: [
          { say: "There's a buckle like that on the gentleman's list.", to: "told", if: "buyNote", unless: DONE },
          { say: "How long has he been gone?", to: "gone" },
          { say: "Something else.", to: "hi" } ] },
        gone: { say: "Eighteen days. Itzal keeps a tally on the side of the stair and thinks I haven't seen it. He said twenty. He's never been on time for anything, it'd be just like him to start.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        told: { say: "What did you say?", choices: [
          { say: "It's on today's note. A belt buckle, brass, a pair of scales. It's not come down yet.", to: "told2", set: "buyNoteTold" },
          { say: "Nothing. I misread it.", to: "kept", set: "buyNoteKept" },
          { say: "Give me an hour. I've a better idea.", to: "wait" } ] },
        wait: { say: "An hour. I've sat eighteen days, I can sit an hour. Don't make it two.", choices: [ BYE ] },
        told2: { say: "... Not come down. No. Not yet, it hasn't. Monday to Thursday. ENEKO! Get your coat, get two Wardens, get the good rope. I'll pay. I'll pay what he pays. I want him dragged down that stair by the ears tonight, and I don't care what he calls me.", choices: [
          { say: "I hope you're in time.", to: "told3" } ] },
        told3: { say: "It's been on the list since this morning. It's never been wrong. But nobody's ever read it out loud, either.", choices: [ BYE ] },
        kept: { say: "Ah. Well. The hand's a bit old-fashioned. ... You'd tell me, though? If there was a thing on there I ought to know.", choices: [
          { say: "I'd tell you.", end: true },
          { say: "You said you don't open the note.", to: "kept2" } ] },
        kept2: { say: "I did say that. Yes. I'll be on the counter if you want me. I'm always on the counter.", choices: [ BYE ] },
        attic: { say: "Keep your voice down. ... Eleven thousand, one tzon and six. As of last night. I go up when she's done and I sit in the chair and read them. Somebody ought to have, once. I start by the window, and I've been round twice.", set: "buyAtticSaid", choices: [
          { say: "Does she know?", to: "attic2" },
          { say: "Is your wife's there?", to: "attic3", if: "buyComb" },
          { say: "Something else.", to: "hi" } ] },
        attic2: { say: "She thinks I'd stop her. I think she'd stop, if she knew I'd seen. So there we are, the two of us, creeping about on one stair at midnight. Don't you go and spoil it.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        attic3: { say: "No. It wasn't on the comb. I looked, first thing. It was only ever a comb, with nine teeth. I'd have known it in a sackful.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
      },
    },

    "keeper-buyer-edurne": {
      name: "A woman bent over a lamp",
      names: [["buyClean", "Edurne, who takes the names off"]],
      start: "hi",
      nodes: {
        hi: { say: "Mind the lamp. If you've come to sell, that's him downstairs. If you've come to look, look from there.", when: [
          ["buyNamesToldDay", "Thirty-one people this morning. Thirty-one. I've found nineteen of them a strip. I've not spoken to so many people since I was born, and none of them has shouted at me yet. What do you want?"],
          ["buyNoteForgedDay", "It came back. It was good, that buckle. I put the wear on the left side, where he leans. I'd have fooled his mother. ... It wasn't his eyes I'd got to fool, was it."],
        ], choices: [
          { say: "What are you doing?", to: "doing", unless: "buyClean" },
          { say: "Where do the names go?", to: "where", if: "buyClean", unless: "buyNames" },
          { say: "I've been in the attic.", to: "attic", if: "buyNames", unless: ["buyEdurneKnows", "buyNamesToldDay"] },
          { say: "Could you make a buckle that's already been worn for years?", to: "forge", if: ["buyNote", "buyBuckle"], unless: DONE },
          { say: "Do you ever take off something that isn't a name?", to: "marks" },
          BYE ] },
        doing: { say: "Taking somebody off a spoon. You go down past the letters, evenly, all over, so there's no hollow where they were. Then you put the scratches back. That's the part nobody else can do. Anyone can make a thing blank. I make it look as though it always was.", set: "buyClean", choices: [
          { say: "Doesn't it trouble you?", to: "trouble" },
          { say: "Something else.", to: "hi" } ] },
        trouble: { say: "He can't sell them with the names on, and if he can't sell them the crews don't bring them down, and then they're not nameless, they're just up there. In the dark. With the names on. So.", choices: [
          { say: "Where do the names go?", to: "where", unless: "buyNames" },
          { say: "Something else.", to: "hi" } ] },
        where: { say: "Go? They're filings. They go in the dust-pan.", choices: [
          { say: "You've ink on your fingers.", to: "ink" },
          { say: "Something else.", to: "hi" } ] },
        ink: { say: "I've a great many things on my fingers. Good evening.", choices: [ BYE ] },
        attic: { say: "... The door sticks. I thought it still stuck. ... Well? Are you going to tell him?", set: "buyEdurneKnows", choices: [
          { say: "Why do you keep them?", to: "keep" },
          { say: "There's one there called Joanes.", to: "joanes", if: "buyJoanes", unless: NAMED },
          { say: "I won't say a word.", to: "quiet" } ] },
        keep: { say: "Because it comes off in my hand. It's the last time anyone will read it, and it's me, and I've a bill to get out by morning. So I write it down. That's all. I'm not religious. I ran out of string in the second year.", choices: [
          { say: "There's one there called Joanes.", to: "joanes", if: "buyJoanes", unless: NAMED },
          { say: "I won't say a word.", to: "quiet" } ] },
        quiet: { say: "No. People say that. ... Mind the third board. It doesn't creak, but I like to think it does.", choices: [ BYE ] },
        joanes: { say: "A knife. Horn handle. 'To Joanes, from G., so you'll cut your own bread.' It came down in the autumn. It's a nice piece. Somebody bought it who peels apples.", choices: [
          { say: "His wife comes here every day to look at his coat.", to: "wife" } ] },
        wife: { say: "I know she does. I'm above the stair. I hear her count the steps. I've had it ready to say to her since the autumn, and every day I think: she's got till she reaches the door, let her have that. ... You'd be better at it. You've only just found out.", choices: [
          { say: "I'll tell her.", to: "wife2" },
          { say: "Let her have the coat.", to: "wife3", set: "buyNamesKept" } ] },
        wife2: { say: "She's in the pledge room in the afternoons, across the landing. Take her up, after. Don't bring the strip down to her. It's not a receipt.", choices: [ BYE ] },
        wife3: { say: "Yes. That's what I say. I say it every day about four o'clock.", choices: [ BYE ] },
        forge: { say: "Worn how? Where? Who by?", choices: [
          { say: "Unai. It's on the gentleman's list, and it hasn't come down yet.", to: "forge2" },
          { say: "Never mind.", end: true } ] },
        forge2: { say: "... I cut the first one. I've the drawing. Brass, thumb-wide, and he leans on the left like a gate. If there's one in the crate, then there's one been sent, and the list's done with him. Is that how it works?", choices: [
          { say: "I don't know. It might be.", to: "forge3", set: "buyNoteForged" },
          { say: "No. Tull should be told.", to: "forge4" } ] },
        forge3: { say: "Then it'll be in the crate by dark, and I'll have put ten years on it by supper. I've spent my life taking people off things. I'd like to put one on. Don't tell him downstairs. He'd want to weigh it.", choices: [ BYE ] },
        forge4: { say: "Then why are you telling me? He's at the counter. He's always at the counter.", choices: [ BYE ] },
        marks: { say: "Crests I leave. The gentleman likes those. There's one I'm asked about, though: a crown with its points down. I scraped it off a tray, my first year. It was there again in the morning. It was there on the bench, under the tray. I've not touched one since.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
      },
    },

    "keeper-buyer-itzal": {
      name: "The girl at the scales",
      names: [["buyItzalMet", "Itzal, who minds the scales"]],
      start: "hi",
      nodes: {
        hi: { say: "Stand off the pan, please. It thinks you're a delivery.", when: [
          ["buyNoteToldDay", "He's back! He's so cross! He ate a whole loaf and told me I'd got the shelves wrong. I'm rubbing out the tally. You can watch if you want."],
          ["buyNoteKeptDay", "Tull's asked me to weigh something and I don't want to. It's a buckle. I know what it weighs. I was there when it was made."],
          ["buyNoteForgedDay", "That makes nineteen. He said twenty. Edurne says the thing that came back's a good sign. She says it with her back to me."],
          ["buyNamesToldDay", "I'm doing the queue. It's one strip each, and you have to say the name first, and it's all right if you can't say it right away. There's a chair for that."],
        ], choices: [
          { say: "Who are you?", to: "who", set: "buyItzalMet" },
          { say: "Teach me to read the weights.", to: "teach", unless: "buyCount" },
          { say: "What does this weigh? In dots and bars?", to: "mine", if: "buyCount" },
          { say: "What are you marking on the stair?", to: "tally", if: "buySon", unless: DONE },
          { say: "Has the note been opened?", to: "note", if: "buyNoteSeen", unless: DONE },
          BYE ] },
        who: { say: "Itzal. I'm a pledge. My aunt left me here against eleven tzon of salt when I was four and she was going to come back on the Tuesday. I've still got the ticket. Tull says I've gained so much interest that nobody could ever afford me.", choices: [
          { say: "Do you mind it?", to: "mind" },
          { say: "Something else.", to: "hi" } ] },
        mind: { say: "I used to stand by the door Tuesdays. Then I started moving things so they'd look nicer from the door. Then it was my shop. I think that's how everybody gets a shop.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        teach: { say: "It's easy. Dot's one. Bar's five. So bar, dot, dot: seven. You don't go past nineteen, you go up. The next row's twenties, and the next is four hundreds, and the next is so many that you'd better be a king. And the little shell means there's nothing there, but on purpose.", set: "buyCount", choices: [
          { say: "Two bars and three dots?", to: "quiz" },
          { say: "Something else.", to: "hi" } ] },
        quiz: { say: "Thirteen. That's the heavy one by the board, no, the one in the pan. Now you've got it you'll see it everywhere. It's on the healer's drawers. It's on the bridge. It's on the bottom of the canal, when it's low. Nobody knows what that one's counting.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        mine: { say: (flags) => { const h = flags.mindHand; if (!h) return "Your hands? Those aren't for sale. Go and pick something up."; const n = Math.round(h.grams), rows = []; for (let k = n; k > 0; k = Math.floor(k / 20)) rows.unshift(k % 20); const row = (d) => (d === 0 ? "a shell" : [Math.floor(d / 5) ? `${said[Math.floor(d / 5)]} ${d >= 10 ? "bars" : "bar"}` : "", d % 5 ? `${said[d % 5]} ${d % 5 > 1 ? "dots" : "dot"}` : ""].filter(Boolean).join(" and ")); return `${count(n)}. So from the top: ${rows.map(row).join("; then ")}. See? It's like a little house.`; }, choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        tally: { say: "Eighteen. It's how many days Unai's been up. He gave me his good knife to mind, so he's got to come back, because he'd want it. That's how pledges work. I've explained it to him.", set: "buyBuckle", choices: [
          { say: "What does he wear, so I'd know him?", to: "wear" },
          { say: "Something else.", to: "hi" } ] },
        wear: { say: "A blue shirt and a big mouth. And a buckle with our scales on. He leans on the left like a gate, so it's worn down that side.", choices: [ BYE ] },
        note: { say: "No! Tull never. ... It's only wax, though. It's sat by the candle. I noticed you could get a thumbnail under it, and I went away and polished something for an hour.", choices: [
          { say: "I might have a look.", to: "note2" },
          { say: "Something else.", to: "hi" } ] },
        note2: { say: "He goes up for his dinner at the middle of the day, and I'm very slow eating mine. That's all I'm saying. I'm a pledge. I'm not allowed opinions.", choices: [ BYE ] },
      },
    },

    "keeper-buyer-eneko": {
      name: "A big man with a lantern jaw",
      names: [["buyHatchSaid", "Eneko, on the night hatch"]],
      start: "hi",
      nodes: {
        hi: { say: "Shop's round the front. This is round the back.", when: [
          ["buyNoteToldDay", "Ninth step, he was. Just sat there. Said he'd been about to come down any minute, and he'd been saying it so long he'd a beard. I carried him the first bit. Don't tell him I told you."],
          ["buyNoteKeptDay", "Somebody put a box on that counter last night, and I was on the hatch, and I never slept, and it never came past me."],
          ["cellarHaskDay", "Nothing for me to do, nights. The inn's been turned out and the crews have gone to ground. I've swept this yard till it's frightened of me."],
        ], choices: [
          { say: "Who comes to the hatch?", to: "hatch" },
          { say: "Why does nobody buy those heads?", to: "heads" },
          { say: "Do you know what's in the attic?", to: "attic", if: "buyClean", unless: "buyNames" },
          BYE ] },
        hatch: { say: "Nobody. They come about one, with a sack, and they've no names, and I put what's in the sack on the scale and the money in the drawer. They've no names and I've no eyes. It's restful.", set: "buyHatchSaid", when: [["cellarHaskDay", "Nobody. It used to be a different nobody, with a sack. Now it's just nobody."]], choices: [
          { say: "They're the crews from under the inn.", to: "crews", if: "cellarSeen" },
          { say: "Something else.", to: "hi" } ] },
        crews: { say: "Are they? I've no eyes, I said. I've feet, though, and I notice theirs are always wet.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        heads: { say: "They're off the old gate. Tull had them for the stone. But the mason won't cut them and the lime man won't burn them. Set one down facing the wall, and it's facing out in the morning. I say good evening. It costs nothing.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        attic: { say: "Paper. I carry up a ream every month and there's never any brought down. I'm not a clever man. But I've wondered what you'd write that much of and not sell.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
      },
    },

    "keeper-buyer-peio": {
      name: "A boy with a full purse",
      names: [["buyPeio", "Peio, who carries the note"]],
      start: "hi",
      nodes: {
        hi: { say: "I'm to wait. I'm not to talk, and I'm not to touch the seal.", when: [
          ["buyNoteToldDay", "He knows. He had me stand there while he read the back of my head. Then he said, 'Tell the shopkeeper that was quick of him.' He wasn't angry. I'd rather he'd been angry."],
          ["buyNoteForgedDay", "I had to carry it back. He held it up and laughed. He said it was the nicest thing anyone had made for him in a long time."],
          ["buyNoteKeptDay", "I didn't bring the box. I only bring the note. I don't know who brings the box."],
        ], choices: [
          { say: "What's he like, your gentleman?", to: "like" },
          { say: "Where do you take the crate?", to: "crate" },
          { say: "Do you ever read them?", to: "read" },
          BYE ] },
        like: { say: "He's polite. It's always just got dark, where he is. I go in at noon, sometimes, and it's just got dark. He gives me a pear.", set: "buyPeio", choices: [
          { say: "Do you eat it?", to: "pear" },
          { say: "Something else.", to: "hi" } ] },
        pear: { say: "My mother says not to. I've got forty-one under my bed, and they're all still ripe.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        crate: { say: "To a door. It isn't always the same door. It's got a crown on it with the points down, and it's always the next one along.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        read: { say: "I can't read. That's why I got the place. He tried me with a page, first, and it had something written on it, and he watched my face. I don't know what it said. The two boys before me could read.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
      },
    },

    "keeper-buyer-garazi": {
      name: "A woman with one hand on a coat",
      names: [["buyGarazi", "Garazi"]],
      start: "hi",
      nodes: {
        hi: { say: "I'm not taking it out. I only come to see it's not been let to get the moth.", when: [
          ["buyNamesToldDay", "It's by the window. She'd put it where it gets the morning. You can see it's her best hand. I've been stood here an hour, and I've thought of eleven things to tell him, and he's not once interrupted."],
          ["buyNamesTold", "I'll go up in the morning. Not tonight. I'd like to have had one more day of not having been."],
        ], choices: [
          { say: "Whose is it?", to: "whose", unless: "buyNamesTold" },
          { say: "Garazi. There's a name in the attic you ought to see.", to: "tell", if: ["buyJoanes", "buyGarazi"], unless: NAMED },
          { say: "What will you do with the coat?", to: "coat", if: "buyNamesToldDay" },
          BYE ] },
        whose: { say: "Joanes's. My husband. He pledged it in the spring to buy rope, and said he'd have it out before the cold. I pay the ticket every week so it can't be sold. It's cold now. He'll be wanting it.", set: "buyGarazi", choices: [
          { say: "Has he been gone since the spring?", to: "spring" },
          { say: "There's a name in the attic you ought to see.", to: "tell", if: "buyJoanes", unless: NAMED },
          { say: "I hope he comes for it.", to: "hope" } ] },
        spring: { say: "He's slow. He's a slow, careful man. He'll be going up it a step at a time, testing each one. I gave him a knife, for his bread, and he said, I'll think of you at every loaf. I said, at every loaf? He said, they're small loaves.", choices: [
          { say: "There's a name in the attic you ought to see.", to: "tell", if: "buyJoanes", unless: NAMED },
          { say: "I hope he comes for it.", to: "hope" } ] },
        hope: { say: "So do I. It's a good coat. ... It still smells of him, if you get in under the collar. A bit less in the damp.", choices: [ BYE ] },
        tell: { say: "In the attic. A name. ... Is it on anything?", choices: [
          { say: "It was on a knife. Horn-handled. It came down in the autumn.", to: "tell2", set: "buyNamesTold" },
          { say: "I may have it wrong. I'll look again.", end: true } ] },
        tell2: { say: "Autumn. ... I was here in the autumn. I'd have been standing just here. ... Did somebody write it down? Somebody wrote it down?", choices: [
          { say: "By hand. She keeps every one.", to: "tell3" } ] },
        tell3: { say: "Then he's not only up there. Then he's on a wall in a house. ... I know nine women on the Row with a ticket in this shop. I'm going to go and knock on some doors. Would you hold this a moment? The sleeve. Just hold the sleeve.", choices: [
          { say: "Hold it.", end: true } ] },
        coat: { say: "I've told Itzal she's to let it. To someone going up who hasn't one. She's to ask them their name, and write it down first.", choices: [ BYE ] },
      },
    },

    "keeper-buyer-unai": {
      name: "Unai, in yesterday's boots",
      start: "hi",
      nodes: {
        hi: { say: "Two Wardens and Eneko! On the ninth step! In front of people! I was coming down anyway.", choices: [
          { say: "You'd been up eighteen days.", to: "days" },
          { say: "May I see the buckle?", to: "buckle" },
          { say: "What did you find?", to: "find" },
          BYE ] },
        days: { say: "Three. I was up three. I'd a sandwich left. ... I'd a sandwich left, and it was still soft.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        buckle: { say: "Everyone wants to see the buckle. Dad keeps touching it. There. It's a buckle. It's got a bit warm lately, that's all. Like it's been in somebody's hand.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        find: { say: "A room like this one. I'm not joking. Counter, shelves, the big scales. Nobody in it. And there was a ticket on every single thing, all written out, and I thought, those are nice, and then I thought: that's my cup.", choices: [
          { say: "What did you do?", to: "did" },
          { say: "Something else.", to: "hi" } ] },
        did: { say: "Put my cup in my bag and sat down on the stair to think. That's where they found me. It's on the table by my bed. It's the same as the one that was already there. It's got the same chip.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
      },
    },

    "keeper-buyer-oihan": {
      name: "A climber with something in a sock",
      start: "hi",
      nodes: {
        hi: { say: "Is this the queue? Is there a queue? I've got a thing. I found a thing.", choices: [
          { say: "Your first?", to: "first" },
          { say: "What is it?", to: "thing" },
          { say: "Don't take his first price.", to: "price", calm: 0.1 },
          BYE ] },
        first: { say: "First time up, first thing, first time I've been this near the front of a shop. I got to the second landing. My mum thinks I'm at my cousin's.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        thing: { say: "It's a little man, sitting down. Green. I thought he'd be cold, with being stone, but he isn't. He was on a step on his own, facing up. I turned him round so he could see out, and then I thought, well, I can't just leave him now.", choices: [
          { say: "You could keep him.", to: "keep" },
          { say: "Something else.", to: "hi" } ] },
        keep: { say: "I need boots. ... I do need boots. ... He's got a sort of face, though, hasn't he.", choices: [ BYE ] },
        price: { say: "There's a second price? ... Right. Right! I'll go hmm. I've been practising. Hmm.", choices: [ BYE ] },
      },
    },

    "keeper-buyer-assizer": {
      name: "The Hall's assizer of weights",
      start: "hi",
      nodes: {
        hi: { say: "Don't touch that one. It's been touched, and I've to start again.", choices: [
          { say: "Do they cheat?", to: "cheat" },
          { say: "What do you try them against?", to: "against" },
          BYE ] },
        cheat: { say: "I have been trying to catch this house out for sixteen years. His beans are good. His stones are true. He buys from thieves, sells to God knows whom, and gives full measure to the hair. I find it very hard to write up.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        against: { say: "Against these, of course. The Hall's own weights were lost in the fire. So the weigh house is measured by the Hall, and the Hall is measured by the weigh house. We've agreed for three hundred years. I try not to think about it after dinner.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
      },
    },

    "keeper-buyer-hatch": {
      name: "Nobody, with a sack",
      start: "hi",
      nodes: { hi: { say: "You're not Eneko.", choices: [
        { say: "What's in the sack?", to: "sack" },
        { say: "No.", end: true } ] },
        sack: { say: "Potatoes. They clank because they're good ones. Go home.", when: [["cellarQuiet", "You know what's in the sack. You were told not to look at it, and you were good about that. Keep on being good about it."]], choices: [ BYE ] } },
    },

    // ---- what there is to look at
    "thing-buyer-note": { name: "A folded note", start: "hi", nodes: { hi: { say: "Good paper, folded in three. Red wax, a crown pressed in it with the points down. The wax has sat near the candle, and one edge has lifted.", when: [
      ["buyNoteToldDay", "The note's been opened, flattened, and pinned to the counter with a knife. Under the last line somebody has written, in a shopkeeper's square hand: NOT FOR SALE."],
      ["buyNoteKeptDay", "A new note. The wax is still soft. It wasn't here when the shop was locked."],
      ["buyNoteForgedDay", "One line, no seal, wrapped round a brass buckle. 'Not this one. I can wait.'"],
      ["buyNote", "The seal sits back down as if it had never been up. If you hadn't read it, you wouldn't know."],
    ], choices: [
      { say: "Get a thumbnail under the wax.", to: "read", unless: ["buyNote", ...DONE], set: ["buyNote", "buyNoteSeen"] },
      { say: "Read it again.", to: "read", if: "buyNote", unless: DONE },
      CLOSE ] },
      read: { say: "A list, in a beautiful old hand. A mask, jade, the left ear chipped. Bells, nine, one without its tongue. A spoon, no name. A belt buckle, brass, a pair of scales cut on it, worn on the left. At the foot there's a place for the date, and it's blank.", choices: [
        { say: "Look round for the mask.", to: "mask" },
        { say: "Press the wax back down.", end: true } ] },
      mask: { say: "It's on the shelf behind the counter. The left ear's chipped. The ticket on it says it came in this morning. There's dust on the note.", choices: [ { say: "Press the wax back down.", end: true } ] } } },
    "thing-buyer-note-watched": { name: "A folded note", start: "hi", nodes: { hi: { say: "Good paper, red wax. You lean in. The shopkeeper, not looking up, moves it two inches further from you.", set: "buyNoteSeen", choices: [ CLOSE ] } } },
    "thing-buyer-board": { name: "The price board", start: "hi", nodes: { hi: { say: "A black board, ruled in chalk. Down the side, a dab of each metal. Beside each, three little stacks of bars and dots. It must mean something to somebody.", when: [
      ["buyCount", "Gold, fifteen pohual, and it's dropped two rows running. Brass, one pohual and two. Copper, eleven. Jade, one tzon and two pohual, and nothing's moved it. Pewter, seven. Iron, two, then one, then a shell."],
    ], choices: [
      { say: "Look at the bottom row again.", to: "iron", if: "buyCount" },
      CLOSE ] },
      iron: { say: "Two beans the weight, last month. One, last week. Today, a shell: nothing there, on purpose. So much iron is coming down the stair that nobody will pay to have it carried.", choices: [ CLOSE ] } } },
    "thing-buyer-pan": { name: "The great balance", start: "hi", nodes: { hi: { say: "A bronze bell in one pan, its mouth stopped with linen. Four stone weights in the other. The beam overhead is longer than you are tall. Nothing touches it, and it's never quite still.", when: [
      ["buyCount", "In one pan, a bell with its mouth stopped with linen. In the other, stones cut twenty, thirteen, five and one: thirty-nine. The beam says they're even. Then it breathes, and they aren't, and then they are."],
    ], choices: [
      { say: "Put a hand on the empty edge.", to: "push" },
      { say: "Why is the bell stopped?", to: "bell" },
      CLOSE ] },
      push: { say: "The pan gives like water, and comes back up into your palm. Four floors above you, something made of paper rustles from one wall to the other.", choices: [ CLOSE ] },
      bell: { say: "You lift a corner of the linen. The clapper is moving, very slightly, side to side. You put the linen back.", choices: [ CLOSE ] } } },
    "thing-buyer-staves": { name: "The traders' staves", start: "hi", nodes: { hi: { say: "Nine old walking staves on end, tied together and wrapped in paper, the paper dabbed with black. The dish in front has a crust in it, and a pinch of something that smells of rain. Someone has poured the staves a very small drink.", choices: [
      { say: "Leave something in the dish.", to: "leave", calm: 0.1 }, CLOSE ] },
      leave: { say: "You've a few crumbs and some lint. You leave the crumbs. It's the sort of thing you'd want done for you, a long way from home.", choices: [ CLOSE ] } } },
    "thing-buyer-crests": { name: "The wall of crests", start: "hi", nodes: { hi: { say: "Twenty-four squares of black cloth, twenty-two of them filled. Shields the size of your palm, each prised off something. A cross, a bend, a pair of pales. Under each, a number in bars and dots. The last two squares are numbered already.", choices: [
      { say: "Look closer at the empty squares.", to: "empty" }, CLOSE ] },
      empty: { say: "The cloth in them is worn, in the shape of a shield. In one the shape is quite sharp. Something has hung there for years, and it hasn't come in yet.", choices: [ CLOSE ] } } },
    "thing-buyer-furnace": { name: "The assay furnace", start: "hi", nodes: { hi: { say: "A brick mouth no bigger than a loaf, and white hot at the back. A row of little cups waiting. It's how you find out what a thing is really made of. You can't do it without there being less of the thing.", choices: [ CLOSE ] } } },
    "thing-buyer-tickets": { name: "The pledge tickets", start: "hi", nodes: { hi: { say: "A wall of pigeon-holes, a torn half-ticket in most. A cradle. A fiddle. A wedding dress, twice. One hole near the bottom has a ticket gone soft as cloth: 'One girl, about four. Against salt. Tuesday.'", choices: [
      { say: "Read the one for the coat.", to: "coat" }, CLOSE ] },
      coat: { say: "'One coat, green, a man's. Against rope.' And then the weeks paid, in dots, by the same hand, on and on, over onto the back, and onto a second ticket pinned to the first.", choices: [ CLOSE ] } } },
    "thing-buyer-dress": { name: "A wedding dress", start: "hi", nodes: { hi: { say: "Linen, a red band at the waist, small squares sewn round the hem by somebody who'd plenty of time and wanted to use it all. The ticket has been renewed twice, and then a line's been put through the date, and 'keep' written over it, in a young round hand.", choices: [ CLOSE ] } } },
    "thing-buyer-bench": { name: "The bench under the window", start: "hi", nodes: { hi: { say: "Gravers in a row, finest to coarsest. A plate with half a word on it: the end's gone, the beginning's still there. Beside it, a slip of paper laid over the metal and rubbed with black, so that the whole word stands up white.", set: "buyClean", choices: [
      { say: "Read the slip.", to: "slip" }, CLOSE ] },
      slip: { say: "'For Maddi, on her nam'. Whoever is rubbing it out has written the missing letter back in, small, in pencil. There's a hook in the wall with a loop of string on it, and dust on the floor, and a clean track through the dust to the stair.", choices: [ CLOSE ] } } },
    "thing-buyer-rubbings": { name: "Five rubbings", start: "hi", nodes: { hi: { say: "Black squares, pinned over a cot. Four of them are numbers in the old count. The fifth is a crown with its points down. It has been hung facing the wall, by the look of the pin holes, and it's facing out.", choices: [ CLOSE ] } } },
    "thing-buyer-mask": { name: "Things on plinths", start: "hi", nodes: { hi: { say: "A jade mask, a crown, a painted book, a mirror of black glass. The tickets say nine hundred years, a thousand, 'v. old'. There isn't a scratch on them. The red in the book is wet red. You could swear there's still a thumb-warmth on the jade.", choices: [
      { say: "Look in the black mirror.", to: "mirror" },
      { say: "Turn a page of the book.", to: "book" },
      CLOSE ] },
      mirror: { say: "You, small and dark, and the room behind you. There are the plinths. There's a sixth, in the mirror, at the end of the row. You don't turn round straight away.", choices: [ { say: "Turn round.", to: "round" } ] },
      round: { say: "Five.", choices: [ CLOSE ] },
      book: { say: "It opens like a screen. Little people in profile, walking, each with a pack on a band round the brow. There's a stair. They go up it on one page and come down it on the next. You count them, both ways. One more comes down.", choices: [ CLOSE ] } } },
    "thing-buyer-covered": { name: "Something under a cloth", start: "hi", nodes: { hi: { say: "A plinth like the others, but with a red cloth over it, down to the ground. The ticket's pinned to the outside: 'Do not weigh.'", choices: [
      { say: "Lift the cloth.", to: "lift" }, CLOSE ] },
      lift: { say: "A bowl of ordinary earth, damp, with a green shoot in it as long as your finger. The cloth's keeping the light off it. It doesn't seem to be slowing it down.", choices: [ { say: "Let the cloth down.", end: true } ] } } },
    "thing-buyer-comb": { name: "A comb in a frame", start: "hi", nodes: { hi: { say: "Bone, nine teeth, a hair still caught in it. It's the only thing in the house without a ticket. Below, a slip of paper is pinned shut with three pins.", set: "buyComb", choices: [
      { say: "Unpin it.", to: "pins" }, CLOSE ] },
      pins: { say: "'One comb, bone, nine teeth.' In a beautiful old hand. There's a place at the bottom for the date, and in it, pressed so hard that the paper's torn, someone has written: THURSDAY.", set: "buyNoteSeen", choices: [ { say: "Pin it shut again.", end: true } ] } } },
    "thing-buyer-map": { name: "A map inked on the wall", start: "hi", nodes: { hi: { say: "The lower floors of the Tower, straight onto the plaster, in the hand of somebody who was told not to draw on walls. Five floors. A red cross on the fifth. Beside it: 'Twenty days. Tell Itzal the knife is a LOAN.'", set: ["buySon", "buyBuckle"], when: [
      ["buyNoteToldDay", "The five floors, the red cross. A sixth floor has been added over it this morning, and then scribbled out, hard. It had a counter in it."],
    ], choices: [
      { say: "Look at what's on the table.", to: "table" }, CLOSE ] },
      table: { say: "A cup with a chip in it. A drawing for a belt buckle: a pair of scales, thumb-wide, 'brass, so they know where to send the bill'. A letter that says 'Dear Dad' and nothing else.", when: [
        ["buyNoteToldDay", "Two cups, side by side. The same glaze, the same chip. You turn one round, to look, and then you can't remember which."],
      ], choices: [ CLOSE ] } } },
    "thing-buyer-names": { name: "Strips of paper, thousands", start: "hi", nodes: { hi: { say: "They hang on cords from wall to wall, and down into the well of the house. A name on each, and a word for what it was on. 'Ines, a thimble.' 'Capt. Orrun, a flask.' 'Mother, a ring.' They're all moving a little. You find you've been holding your breath, so as not to.", set: ["buyNames", "buyClean"], when: [
      ["buyNamesToldDay", "There are gaps in the cords this morning. Under each gap, on the floor, somebody has left something: a flower, a bun, a very small shoe."],
    ], choices: [
      { say: "Read along the one by the window.", to: "row" },
      { say: "Find the oldest.", to: "old" },
      CLOSE ] },
      row: { say: "'Beñat, a hammer.' 'Nobody's girl, a locket.' 'To Joanes, from G., so you'll cut your own bread: a knife.' 'Xochi, Xochi, Xochi, a school slate.' 'E., a graver.' That last one's in a different hand.", set: "buyJoanes", choices: [
        { say: "Read on.", to: "row2" }, CLOSE ] },
      row2: { say: "You read on until your neck hurts. You don't find your own. You realise that you'd been looking for it.", choices: [ CLOSE ] },
      old: { say: "On the boards behind, pasted flat, gone brown as tea. The ink's nearly gone. These aren't words, they're pictures: a deer's head and seven dots, a house and three, a flower and one. They wore the day they were born on for a name. So somebody was doing this before her. A long time before her.", choices: [ CLOSE ] } } },
    "thing-buyer-chair": { name: "A red armchair", start: "hi", nodes: { hi: { say: "It's a big man's chair, and it's been sat in. There's a blanket, a cold cup, and a pair of spectacles, folded. From here you can read the ones by the window without getting up.", choices: [ CLOSE ] } } },
    "thing-buyer-heads": { name: "Three stone heads", start: "hi", nodes: { hi: { say: "Off a gate, or a god. Broad lips, broad noses, each in a tight cap, each looking politely past you. Someone has given the middle one a flower. The moss has been scrubbed off their eyes.", choices: [
      { say: "Turn one to face the wall.", to: "turn" }, CLOSE ] },
      turn: { say: "It's far too heavy. You get your shoulder to it, and it doesn't so much as grate. But when you straighten up, you've the feeling it's being kind about it.", choices: [ CLOSE ] } } },
    "thing-buyer-tally": { name: "Marks on the side of the stair", start: "hi", nodes: { hi: { say: "Bars and dots, cut small in the boards with a good knife, one group to a stair-tread. They get newer as they go up.", when: [
      ["buyNoteToldDay", "Somebody's been at the marks with sandpaper, and got bored, and drawn a loaf."],
      ["buyCount", "Bars and dots, cut small with a good knife. Old counts, some of them: people, going up. The last is a new one, and low, where a girl would reach: three bars and three dots. Eighteen."],
    ], choices: [ CLOSE ] } } },
  }, {
    "keeper-buyer-itzal": { shaken: "You can hold on to the rail. It's bolted.", cruel: "Hands where the scales can see them, please.", kind: "Oh, it's you. You can stand on the pan if you like." },
    "keeper-buyer-edurne": { shaken: "Your hands are shaking. Don't bring them near my bench.", hollow: "You've had something taken off you. It's a good job. You can hardly see where it was.", kind: "You walk softly. I don't mind you." },
    "keeper-buyer-peio": { cruel: "He'd like you, I think.", hollow: "You look like you've eaten the pear." },
    "keeper-buyer-garazi": { shaken: "Sit down, love. You're worse than I am.", kind: "You've a kind face. I'd half hoped nobody would come in with one of those." },
  });

  // ---- what there is to look at, and to overhear
  const TULL = ["keeper-buyer", "Tull"], EDURNE = ["keeper-buyer-edurne", "Edurne"], ITZAL = ["keeper-buyer-itzal", "Itzal"], ENEKO = ["keeper-buyer-eneko", "Eneko"], PEIO = ["keeper-buyer-peio", "The boy"], GARAZI = ["keeper-buyer-garazi", "Garazi"], UNAI = ["keeper-buyer-unai", "Unai"], OIHAN = ["keeper-buyer-oihan", "A climber"], HATCH = ["keeper-buyer-hatch", "Somebody with a sack"], ASSIZER = ["keeper-buyer-assizer", "The Hall's man"];
  const AT = ["buyCounter", "buyWrite"];
  window.Tale.add({
    things: [
      { key: "thing-buyer-note", at: [-22.2, G + 1.04, 213.43], name: "look at the note", busy: AT }, { key: "thing-buyer-note-watched", at: [-22.2, G + 1.04, 213.43], name: "look at the note", by: AT },
      { key: "thing-buyer-board", at: [-20.6, G + 1.75, 208.28], name: "read the price board", busy: ["buyPrices"] },
      { key: "thing-buyer-pan", at: [-19.9, G + 0.7, 211.35], name: "look at the great balance" }, { key: "thing-buyer-pan", at: [-19.9, G + 0.6, 214.25], name: "look at the great balance" },
      { key: "thing-buyer-staves", at: [-23.15, G + 1.2, 208.7], name: "look at the staves" },
      { key: "thing-buyer-crests", at: [-25.6, G + 1.45, 208.25], name: "look at the crests" },
      { key: "thing-buyer-furnace", at: [-26.4, G + 1.1, 213.95], name: "look in the furnace", busy: ["buyFurnace"] },
      { key: "thing-buyer-tickets", at: [-24.35, F1 + 1.45, 209.15], name: "read the tickets", busy: ["buyDesk"] },
      { key: "thing-buyer-dress", at: [-26.4, F1 + 1.0, 212.6], name: "look at the dress" },
      { key: "thing-buyer-bench", at: [-26.65, F1 + 0.9, 216.0], name: "look at the bench", busy: ["buyGrave"] },
      { key: "thing-buyer-rubbings", at: [-25.5, F1 + 1.5, 213.12], name: "look at the rubbings", busy: ["buyCot"] },
      { key: "thing-buyer-mask", at: [-20.3, F2 + 1.05, 208.55], name: "look at the things on the plinths" },
      { key: "thing-buyer-covered", at: [-17.27, F2 + 1.0, 214.35], name: "look under the cloth" },
      { key: "thing-buyer-comb", at: [-27.0, F2 + 1.55, 210.4], name: "look at the comb" },
      { key: "thing-buyer-map", at: [-27.0, F2 + 1.4, 214.3], name: "look at the wall", busy: ["buyUnaiBed"] },
      { key: "thing-buyer-names", at: [-25.6, F3 + 1.6, 213.2], name: "read the strips" }, { key: "thing-buyer-names", at: [-26.9, F3 + 1.3, 210.6], name: "read the strips" }, { key: "thing-buyer-names", at: [-22.6, F3 + 1.6, 215.9], name: "read the strips" },
      { key: "thing-buyer-chair", at: [-17.75, F3 + 0.6, 217.1], name: "look at the chair", busy: ["buyRead"] },
      { key: "thing-buyer-heads", at: [-32.8, 0.7, 220.1], name: "look at the stone heads" },
      { key: "thing-buyer-tally", at: [-21.0, G + 1.05, 220.4], name: "look at the marks" },
    ],
    heard: [
      { id: "buy-home", who: [TULL, UNAI], if: "buyNoteToldDay", lines: [[1, "Two Wardens, Dad."], [0, "I'd have sent four. There were only two on."], [1, "I was fine."], [0, "I know you were. Eat your egg."]] },
      { id: "buy-home2", who: [ITZAL, UNAI], if: "buyNoteToldDay", lines: [[1, "I'll have my knife back."], [0, "Have you got the ticket?"], [1, "There wasn't a ticket!"], [0, "Then I don't see how I can help you, sir."]] },
      { id: "buy-names", who: [EDURNE, GARAZI], if: "buyNamesToldDay", lines: [[1, "Is that your writing? You've made the J very nicely."], [0, "It was a nice J. It was somebody's best."], [1, "It was mine. I cut it with a nail."], [0, "... I know. I had to go very carefully."]] },
      { id: "buy-boy", who: [TULL, PEIO], unless: DONE, set: "buyNoteSeen", lines: [[0, "Same as always?"], [1, "He says there's no hurry. He says it'll all be down by Thursday."], [0, "... What will?"], [1, "He just says all."]] },
      { id: "buy-boypan", who: [ITZAL, PEIO], lines: [[0, "Do you want to sit on the scales? It's quiet."], [1, "I'm not to talk."], [0, "You can sit without talking."], [1, "... He weighs me too. Every time I go in."]] },
      { id: "buy-weights", who: [ITZAL, ASSIZER], lines: [[1, "And this one? Its number's worn off."], [0, "That's nine. It's always been nine."], [1, "How do you know?"], [0, "It looks at me like a nine."]] },
      { id: "buy-ticket", who: [ITZAL, GARAZI], unless: "buyNamesToldDay", set: "buyGarazi", lines: [[1, "That's this week. And that's next, in case."], [0, "You've paid till the thaw, Garazi."], [1, "Well. He's slow."], [0, "I turned the collar for you. For the damp."]] },
      { id: "buy-supper", who: [EDURNE, TULL], unless: DONE, set: ["buySon", "buyBuckle"], lines: [[0, "You've laid five."], [1, "Have I?"], [0, "He said twenty days. It's not twenty."], [1, "I know what he said. The boy can't count. It's a disgrace, in this house."]] },
      { id: "buy-first", who: [TULL, OIHAN], lines: [[1, "Hmm."], [0, "I haven't said anything yet."], [1, "No. But. Hmm."], [0, "... Twelve. And I'll tell you what, keep the sock."]] },
      { id: "buy-sack", who: [ENEKO, HATCH], set: "buyHatchSaid", lines: [[1, "Four tzon, I made it."], [0, "Three and fifteen."], [1, "It was four on the drain steps."], [0, "Then you want to wring it out before you weigh it."]] },
    ],
    dawns: { buyNoteTold: "buyNoteToldDay", buyNoteKept: "buyNoteKeptDay", buyNoteForged: "buyNoteForgedDay", buyNamesTold: "buyNamesToldDay" },
  });

  // ---- what the town hears of it (regard.js)
  window.Regard.add({
    people: { "keeper-buyer-oihan": "street", "keeper-buyer-assizer": "hall", "keeper-buyer-hatch": "crews", "keeper-buyer-peio": null, "keeper-buyer-garazi": null, "keeper-buyer-unai": null, "keeper-buyer-edurne": null },
    deeds: {
      buckle: { flag: "buyNoteTold", from: ["buyer"], minds: { buyer: 3, street: 1, inn: 1 } },
      unsaid: { flag: "buyNoteKept", from: ["buyer"], quiet: true, minds: { buyer: 0.5 }, out: { buyer: -6, street: -1.5, inn: -1.5 } },
      second: { flag: "buyNoteForged", from: ["buyer"], quiet: true, minds: { buyer: 2 } },
      names: { flag: "buyNamesTold", from: ["buyer", "street"], minds: { buyer: 1.5, street: 2.5, inn: 1.5, healer: 1 } },
    },
    news: {
      buckle: { street: "They say the buyer's boy was carried down the ninth step by the seat of his trousers, and that it was you who said to go.", inn: "Tull stood the whole room a drink. Tull! He said it was your health, and then he had to go outside for a minute." },
      "unsaid!": { buyer: "You'd read it. You stood at that counter, with it read, and you were asked. You were asked.", street: "You knew about the buyer's boy, and you let the old man go on laying the table.", inn: "That's a thing to tell across a bar. You knew, and you had another drink." },
      second: { buyer: "There were two buckles, weren't there? The one that came back's a bean light. ... Thank you for trying it." },
      names: { street: "My mother's thimble was on that wall. With her name to it. I'd not have gone and looked if Garazi hadn't come knocking, and she'd not have known but for you.", inn: "There's been a queue at the buyer's all day, and nobody's selling. They come in here after and they don't say much, but they say it to each other.", healer: "I've written to the buyer's, for eleven names. She sent me fourteen." },
    },
    said: {
      buckle: "That the buyer's boy's home, and cross, and that somebody read a thing they shouldn't have and said it out loud. They think the better of you for it.",
      names: "That there's a wall of names over the buyer's shop, and it was you who told Garazi. There's been a good deal of quiet over it. It's the right sort.",
    },
    mine: {
      buckle: "I read a sealed note, and told a man his son was on it.", unsaid: "I knew the buyer's boy was on a list. I didn't say.",
      second: "I had a buckle made, to send in place of somebody.", names: "I told a woman where her husband's name was.",
    },
  });
})();
