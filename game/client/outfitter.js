// The outfitter's on Hall Square (tools/tower-outfitter.py): its people and
// their days (house.js), what they say (talk.js), what can be looked at and
// overheard (tale.js), and the glass one dresses at.
//
// The house: Isaura's shop makes over what comes down from the Tower. Izel
// sorts it, Tomil dyes, Nekane weaves, Benat soles the boots, Marrec carts
// it in (and leaves parcels at wrong doors: the town's first errand).
//
// Its story, the coat: Isaura's boy Teo went up at eleven to tend lamps,
// one season, nine years ago. She cuts him a coat each winter, a size up.
// Among what came down Izel has found the one he left in, let out twice in
// a hand that is nobody's in town, and hidden it. The player may find it
// and tell Isaura, send it back up with a word in the hem, or leave it be.
//   coatRumour (heard or told there is something Izel hides), coatSeen,
//   coatsSeen (the nine), teoKnown (teoTold: by her), coatRead (what Nekane reads in it),
//   coatHeld; then one of coatTold, coatSent (then coatReply, once the
//   strip of linen has come down and been given), coatKept; each one's
//   ...Day from the next dawn, coatSentDay's own next dawn coatBackDay
// Nobody says who let the sleeves out.
window.Outfitter = (() => {
  const G = 0.15, F1 = 4.35, F2 = 7.85;
  const N = {
    // the square, the quay
    corner: [13.6, 0, 193.4], front: [14.5, 0, 200.15], quayOut: [26.95, 0, 194.4],
    // the shop
    door: [17.8, G, 200.15], west: [19.3, G, 200.05], mid: [21.4, G, 200.0], east: [23.5, G, 199.75], bench: [18.7, G, 201.2],
    behindE: [23.3, G, 201.0], behind: [23.3, G, 201.88], rackN: [23.35, G, 198.3], rackS: [23.3, G, 197.66], aisle: [21.4, G, 197.62], aisleW: [19.4, G, 197.62], glass: [24.2, G, 200.6],
    // the sorting room, the dye room
    byDoor: [25.0, G, 199.75], sort: [27.15, G, 199.75], sortN: [27.05, G, 201.3], sortS: [27.15, G, 198.4], quayIn: [27.0, G, 197.35],
    toDye: [26.75, G, 202.45], dye: [26.75, G, 203.6], dyeM: [28.6, G, 205.0], dyeW: [26.0, G, 205.6],
    // the stair
    foot: [30.33, G, 197.4], half: [30.33, 2.25, 201.35], half0: [30.33, 2.25, 201.95], half1: [28.97, 2.25, 201.95], half2: [28.97, 2.25, 201.35], top: [28.97, F1, 197.5],
    foot2: [30.33, F1, 197.55], upper: [30.33, 6.1, 200.7], upper0: [30.33, 6.1, 201.6], upper1: [28.97, 6.1, 201.6], upper2: [28.97, 6.1, 200.7], top2: [28.97, F2, 197.5],
    // the first floor: the button room, the loom room, the gallery round the shop's well
    hall: [27.2, F1, 197.5], hallN: [27.3, F1, 199.75], hallE: [27.75, F1, 200.6], hallE2: [27.75, F1, 202.0], toLoom: [26.7, F1, 202.3], loom: [26.65, F1, 203.45], loomW: [26.4, F1, 205.3], loomN: [27.0, F1, 206.5],
    galE: [25.0, F1, 199.75], galNE: [25.0, F1, 201.7], galN: [21.4, F1, 201.72], galNW: [17.95, F1, 201.72], galW: [17.95, F1, 199.8], galSW: [18.02, F1, 197.76], galS: [21.4, F1, 197.76], galSE: [24.9, F1, 197.75],
    // the second: the coats room, Isaura's, the kitchen
    hall2: [27.2, F2, 197.5], hall2N: [27.2, F2, 199.75], coatsE: [25.0, F2, 199.75], coats: [23.4, F2, 199.75], coatsS: [25.05, F2, 198.5], isauraE: [22.0, F2, 199.75], isaura: [20.6, F2, 199.75], isauraN: [19.7, F2, 200.9],
    toKitchen: [26.7, F2, 202.3], kitchen: [26.65, F2, 203.65], kitchenE: [29.2, F2, 204.1], kitchenM: [26.5, F2, 204.3], kitchenM2: [26.15, F2, 204.65], kitchenM3: [26.18, F2, 205.75], kitchenW: [26.5, F2, 206.25],
  };
  const WAYS = [
    ["bridge", "corner"], ["corner", "front"], ["front", "door", "front"], ["corner", "quayOut"], ["quayE", "quayOut"], ["quayOut", "quayIn", "quay"],
    ["door", "west"], ["west", "mid"], ["mid", "east"], ["west", "bench"], ["east", "glass"], ["east", "behindE"], ["glass", "behindE"], ["behindE", "behind"], ["east", "rackN"], ["rackN", "rackS"], ["rackS", "aisle"], ["aisle", "aisleW"], ["aisleW", "west"],
    ["east", "byDoor"], ["byDoor", "sort", "shop"], ["sort", "sortN"], ["sort", "sortS"], ["sortS", "quayIn"], ["sortN", "toDye"], ["toDye", "dye", "dye"], ["dye", "dyeM"], ["dye", "dyeW"], ["dyeM", "dyeW"],
    ["quayIn", "foot"], ["foot", "half"], ["half", "half0"], ["half0", "half1"], ["half1", "half2"], ["half2", "top"],
    ["top", "hall"], ["hall", "hallN"], ["hallN", "galE", "gallery"], ["hallN", "hallE"], ["hallE", "hallE2"], ["hallE2", "toLoom"], ["toLoom", "loom", "loom"], ["loom", "loomW"], ["loomW", "loomN"],
    ["galE", "galNE"], ["galNE", "galN"], ["galN", "galNW"], ["galNW", "galW"], ["galW", "galSW"], ["galSW", "galS"], ["galS", "galSE"], ["galSE", "galE"],
    ["top", "foot2"], ["foot2", "upper"], ["upper", "upper0"], ["upper0", "upper1"], ["upper1", "upper2"], ["upper2", "top2"],
    ["top2", "hall2"], ["hall2", "hall2N"], ["hall2N", "coatsE", "coats"], ["coatsE", "coats"], ["coatsE", "coatsS"], ["coats", "isauraE"], ["isauraE", "isaura", "isaura"], ["isaura", "isauraN"],
    ["hall2N", "toKitchen"], ["toKitchen", "kitchen", "kitchen"], ["kitchen", "kitchenE"], ["kitchen", "kitchenM"], ["kitchenM", "kitchenM2"], ["kitchenM2", "kitchenM3"], ["kitchenM3", "kitchenW"],
  ];
  const N_ = -Math.PI, S_ = 0, E_ = -Math.PI / 2, W_ = Math.PI / 2; // facing +z, -z, +x, -x
  const SPOTS = {
    counter: ["behind", 21.9, G, 201.87, S_, "stand"], counter2: ["behind", 20.5, G, 201.87, S_, "stand"], cut: ["mid", 21.2, G, 199.18, S_, "cut"], cut2: ["aisle", 20.7, G, 197.66, N_, "cut"],
    stove: ["east", 24.95, G, 198.62, W_, "sit"], cobble: ["bench", 18.25, G, 202.05, W_, "cobble"], sweep: ["west", 19.6, G, 200.1, E_, "sweep"],
    dais: ["glass", 24.25, G + 0.196, 201.55, N_, "pinned"], mirror: ["glass", 24.25, G + 0.196, 201.55, N_, "stand"], hem: ["glass", 24.0, G, 200.72, N_, "hem"],
    ask: ["mid", 21.7, G, 200.45, N_, "stand"], wait: ["mid", 20.3, G, 200.4, N_, "stand"], rack: ["rackN", 23.5, G, 197.78, S_, "rummage"], folded: ["aisle", 21.6, G, 197.64, S_, "rummage"], boots: ["bench", 19.0, G, 201.75, N_, "stand"],
    sort: ["sortN", 26.98, G, 201.2, W_, "rummage"], baskets: ["sort", 27.3, G, 199.9, E_, "rummage"], quay: ["sortS", 27.2, G, 198.2, N_, "stand"],
    rail: ["front", 15.3, 0, 198.0, E_, "rummage"], rule: ["quayOut", 23.4, 0, 195.62, N_, "rummage"], look: ["front", 14.9, 0, 201.6, E_, "stand"],
    vat1: ["dyeM", 29.55, G, 203.95, E_, "stir"], vat2: ["dyeM", 29.55, G, 205.35, E_, "stir"], vat3: ["dyeM", 29.55, G, 206.75, E_, "stir"], hang: ["dye", 27.6, G, 204.0, N_, "hang"], basin: ["dyeW", 25.2, G, 206.1, N_, "rummage"], rinse: ["dyeM", 27.6, G, 206.5, N_, "rummage"],
    hats: ["galW", 17.95, F1, 199.5, W_, "stand"], hats2: ["galW", 17.95, F1, 200.4, W_, "stand"], well: ["galN", 21.4, F1, 201.62, S_, "lean"], well2: ["galW", 18.02, F1, 198.8, E_, "lean"], perch: ["galNW", 17.45, F1, 201.75, E_, "sit"], gloves: ["galNE", 24.6, F1, 201.8, N_, "rummage"], bolts: ["galN", 20.4, F1, 201.75, N_, "stand"],
    weave: ["loom", 28.6, F1, 203.42, N_, "weave"], strap: ["loomW", 25.0, F1, 205.25, N_, "strap"], buttons: ["hallE", 27.6, F1, 201.1, W_, "rummage"],
    sew: ["coats", 23.4, F2, 198.5, S_, "sew"], coats: ["coats", 23.7, F2, 201.35, N_, "stand"], window: ["coatsS", 24.95, F2, 197.6, S_, "stand"], bedI: ["isauraN", 18.55, F2, 202.0, S_, "lie"],
    table1: ["kitchen", 27.2, F2, 204.6, N_, "sit"], table2: ["kitchen", 28.1, F2, 204.6, N_, "sit"], table3: ["kitchenW", 27.1, F2, 206.1, S_, "sit"], cook: ["kitchenE", 29.65, F2, 204.75, E_, "stir"],
    bedZ: ["kitchenW", 24.78, F2, 207.1, E_, "lie", 0.62], bedN: ["kitchen", 24.78, F2, 203.4, E_, "lie", 0.62],
  };

  // ---- how they work (house.js `poses`: degrees over a standing body)
  const POSES = {
    cut(set, arm, t, i) { const s = Math.max(0, Math.sin(t * 5 + i)) * (Math.sin(t * 0.5 + i) > -0.4 ? 1 : 0); set("torso", 1, 20); set("head", 1, 12); arm("left", 50, 14, 22); arm("right", 48 + 6 * Math.sin(t * 0.5 + i), 4, 24 + 12 * s); },
    rummage(set, arm, t, i) { const a = Math.sin(t * 1.3 + i), b = Math.sin(t * 0.9 + i * 2); set("torso", 1, 16); set("head", 1, 14); arm("left", 46 + 14 * a, 4 + 6 * b, 34 - 10 * a); arm("right", 46 - 14 * a, 4 - 6 * b, 34 + 14 * b); },
    hang(set, arm, t, i) { const a = Math.max(0, Math.sin(t * 0.6 + i)); set("head", 1, -22 * a); arm("left", 60 + 90 * a, 6, 40 - 26 * a); arm("right", 60 + 96 * a, 6, 40 - 26 * a); },
    stir(set, arm, t, i) { const a = Math.sin(t * 1.5 + i), b = Math.cos(t * 1.5 + i); set("torso", 1, 12 + 4 * b); set("torso", 0, 7 * a); arm("left", 58 + 9 * b, -4 + 8 * a, 46); arm("right", 44 + 9 * b, 2 - 8 * a, 60); },
    sweep(set, arm, t, i) { const s = Math.sin(t * 2.2 + i); arm("right", 34, 2, 70); arm("left", 22, 0, 42); set("torso", 0, 13 * s); set("torso", 1, 9); },
    pinned(set, arm, t, i) { const s = Math.sin(t * 0.8 + i) * 3; arm("left", 2, 78 + s, 4); arm("right", 2, 78 - s, 4); },
    lean(set, arm) { set("torso", 1, 18); set("head", 1, 16); arm("left", 44, 12, 52); arm("right", 44, 12, 52); },
    hem(set, arm, t, i) {
      set("left-leg", 0, 88); set("left-knee", 0, 92); set("right-leg", 0, 2); set("right-knee", 0, 96); set("right-foot", 0, -30);
      const s = Math.sin(t * 2.1 + i); set("torso", 1, 14); set("head", 1, 10); arm("left", 52, 2, 50); arm("right", 48 + 6 * s, 0, 58 - 10 * s);
      return -0.44;
    },
    sew(set, arm, t, i, chair) { const s = Math.sin(t * 1.7 + i); set("torso", 1, 14); set("head", 1, 20); arm("left", 34, 0, 78); arm("right", 36 + 8 * Math.max(0, s), 4 + 22 * Math.max(0, s), 84 - 14 * Math.max(0, s)); return chair(); },
    weave(set, arm, t, i, chair) { const s = Math.sin(t * 1.1 + i), b = Math.max(0, Math.sin(t * 2.2 + i)); set("torso", 1, 8 + 6 * b); set("head", 1, 12); arm("left", 48 + 8 * b, 12 + 14 * s, 44); arm("right", 48 + 8 * b, 12 - 14 * s, 44); return chair(); },
    strap(set, arm, t, i) { // (knelt back on the heels, leaning into the strap)
      for (const s of ["left", "right"]) { set(`${s}-leg`, 0, 62); set(`${s}-knee`, 0, 148); set(`${s}-foot`, 0, -34); }
      const s = Math.sin(t * 1.2 + i); set("torso", 1, -4 + 5 * s); set("head", 1, 12); arm("left", 56, 6 + 8 * s, 40); arm("right", 56, 6 - 8 * s, 40);
      return -0.6;
    },
    cobble(set, arm, t, i, chair) { const s = Math.max(0, Math.sin(t * 4.4 + i)) * (Math.sin(t * 0.6 + i) > -0.3 ? 1 : 0); set("torso", 1, 18); set("head", 1, 16); arm("left", 42, 2, 62); arm("right", 34 + 26 * s, 6, 66 + 22 * s); return chair(); },
  };

  // The people. Somebody is up at every hour of the night: a parcel can
  // always be handed in.
  const CAST = [
    { name: "keeper-outfitter", form: 1, outfit: "chiton", dye: "murrey", trim: "weld", day: [[1, "bedI"], [5, "window"], [6.4, "counter"], [12.6, "stove"], [13.4, "counter"], [16.6, "cut"], [18.8, "counter"], [21.3, "sew"]] },
    { name: "keeper-outfitter-izel", form: 1, outfit: "peasant", dye: "green", trim: "linen", prop: { kind: "broom", at: ["sweep"] }, day: [[23.2, "bedZ"], [5.7, "sweep"], [6.8, "sort"], [8.6, "hem"], [10, "cut2"], [11.9, "table1"], [13.3, "sort"], [16.8, "counter2"], [18.6, "sort"], [19.6, "cook"], [20.3, "table1"], [21.2, "counter2"]] },
    { name: "keeper-outfitter-nekane", form: 1, outfit: "chiton", dye: "black", trim: "madder", day: [[4.2, "bedN"], [8.6, "weave"], [11.7, "table2"], [13.3, "weave"], [16.2, "strap"], [19.2, "cook"], [19.6, "table2"], [20.6, "weave"]] },
    { name: "keeper-outfitter-tomil", form: 0, outfit: "peasant", dye: "woad", trim: "madder", day: [[3, "basin"], [5.4, "goneE"], [7.2, "vat1"], [10, "vat2"], [11.6, "table3"], [13.1, "vat3"], [14.6, "hang"], [15.6, "rinse"], [17, "vat2"], [19.6, "goneE"]] },
    { name: "keeper-outfitter-benat", form: 0, outfit: "peasant", dye: "russet", trim: "linen", day: [[7.5, "cobble"], [12.1, "goneS"], [12.9, "cobble"], [18.6, "gone"]] },
    { name: "keeper-outfitter-marrec", form: 0, outfit: "nomad", dye: "russet", trim: "black", prop: "sack", day: [[0, "goneE"], [6.5, "quay"], [7.5, "goneE"], [14.8, "quay"], [15.8, "goneE"]] },
    // (who comes every morning to go through what has come down)
    { name: "keeper-outfitter-amaia", form: 1, outfit: "chiton", dye: "linen", trim: "black", day: [[0, "gone"], [7.8, "baskets"], [9, "gone"]] },
    { name: "keeper-outfitter-climber", form: 0, outfit: "nomad", dye: "green", trim: "russet", day: [[0, "goneS"], [8.4, "dais"], [10.1, "goneS"]] },
    // customers, by the hour
    { day: [[0, "gone"], [10.6, "mirror"], [11.7, "hats"], [12.4, "gone"]], form: 1, outfit: "chiton", dye: "weld" },
    { day: [[0, "goneE"], [9.2, "ask"], [10, "goneE"], [17.4, "stove"], [18.5, "goneE"]], outfit: "peasant", dye: "madder", trim: "black", kit: "light" },
    { day: [[0, "goneS"], [9.4, "rack"], [10.4, "wait"], [11, "goneS"], [15, "mirror"], [16, "goneS"]], outfit: "nomad" },
    { day: [[0, "gone"], [11, "gloves"], [11.8, "well"], [12.5, "gone"], [16, "folded"], [17, "ask"], [17.7, "gone"]], form: 1 },
    { day: [[0, "goneE"], [13.6, "boots"], [14.4, "rack"], [15.2, "goneE"]], outfit: "peasant" },
    { day: [[0, "gone"], [8.8, "rail"], [9.8, "folded"], [10.8, "perch"], [11.6, "gone"], [17.6, "rail"], [18.6, "gone"]], form: 1, outfit: "peasant", dye: "weld" },
    { day: [[0, "goneE"], [10.2, "rule"], [10.9, "bolts"], [12, "goneE"], [15.8, "well2"], [16.8, "goneE"]], outfit: "chiton", dye: "russet" },
    { day: [[0, "goneS"], [12, "look"], [12.7, "rack"], [13.5, "well"], [14.3, "goneS"]] },
    { day: [[0, "gone"], [13, "hats2"], [14, "gloves"], [15, "perch"], [15.8, "gone"]], form: 1, outfit: "nomad", dye: "madder" },
    { day: [[0, "goneE"], [7.6, "look"], [8.2, "goneE"], [18.2, "folded"], [19.1, "stove"], [20.6, "goneE"]], outfit: "peasant", dye: "woad" },
    { day: [[0, "goneS"], [14.2, "bolts"], [15, "buttons"], [15.9, "goneS"], [19.3, "ask"], [20.1, "well"], [21, "goneS"]], outfit: "druid" },
  ];

  const inside = (p) => p[1] > -1 && p[1] < 11.3 && p[0] > 14.7 && p[2] > 194.8 && p[0] < 31.55 && (p[2] < 203.2 || (p[0] > 23.6 && p[2] < 208.3));

  for (const c of CAST) c.kit = c.kit || "dyed"; // (a dyer's house: everyone in it in colours)
  const H = window.House.add({
    id: "outfitter", needs: "hearth-outfitter", doors: "door-outfitter-", leaves: { front: ["front-half"] }, inside, nodes: N, ways: WAYS, spots: SPOTS, poses: POSES, cast: CAST,
    // the glass by the counter (main.js glassFrame): its plane faces -z
    glass: { x0: 23.88, x1: 24.62, y0: 0.5, y1: 2.2, z: 202.55 },
  });

  // ---- what they say
  const { BYE } = window.Talk;
  const DONE = ["coatTold", "coatSent", "coatKept"];                   // (what to do about the coat, settled)
  const handIn = (to) => ({ say: "I've brought Isaura's parcel.", to, if: "parcelGot", unless: "parcelDone", set: "parcelDone", send: "deliver 1" });
  const leave = (say = "Leave it.") => ({ say, end: true });

  window.Talk.add({
    "keeper-outfitter": {
      name: "Isaura, the outfitter",
      start: "hi",
      nodes: {
        hi: { say: "Wool, leather, a little mail if you can carry it. Everything here was somebody's once. I just make it fit the next somebody.", when: [
          [["coatBackDay", "!coatReply"], "Izel says there's something come down with my mark on it. She won't say what. She's asked me three times if I'd like to sit."],
          ["coatReplyDay", "Come in, come in. I've a sleeve to set and no patience. I had the length wrong, you see. Nine years I've had the length wrong."],
          ["coatToldDay", "Come in, love. Mind the pins. I've a coat on the table and for once I know who it's for."],
        ], choices: [
          { say: "Here's your parcel.", to: "done", if: "parcelGot", unless: "parcelDone", set: "parcelDone", send: "deliver 1" },
          { say: "This came down for you.", to: "strip", if: "stripHeld" },
          { say: "Do you sell packs?", to: "packs" },
          { say: "About your parcel...", to: "still", if: "parcelAsked", unless: "parcelGot" },
          { say: "Anything I can do for you?", to: "ask", if: "!parcelAsked" },
          { say: "Could you make me something to wear?", to: "dress" },
          { say: "Somebody's once?", to: "once" },
          { say: "What would you wear up the Tower?", to: "wear" },
          { say: "Who are the nine coats for?", to: "teo", if: "coatsSeen", unless: ["teoTold", "coatTold", "coatSent"] },
          { say: "Something of his came down.", to: "tell", if: ["coatSeen", "teoKnown"], unless: ["coatTold", "coatSent"] },
          BYE ] },
        ask: { say: "Since you ask. The carter left my parcel of dyed wool at the wrong door. Over the canal, at Sister Maelis's, I'd wager: he always mixes up the two of us. My knees don't like the bridge. Would you fetch it?", choices: [
          { say: "I'll fetch it.", to: "yes", set: "parcelAsked" },
          { say: "Not now.", to: "hi" } ] },
        yes: { say: "You're a dear. Sackcloth, tied with red twine, my mark on the side. Over the bridge, through the gate, the healer's is on the arcade to the right.", choices: [ BYE ] },
        still: { say: "Still over the canal, is it? Sister Maelis's, on the arcade past the gate. Sackcloth, red twine.", choices: [ { say: "On my way.", end: true } ] },
        done: { say: "That's the one! Feel the weight of that wool. Dyed in the old way, with the shells off the moat wall. I'll not forget this. Come back when you need something warm.", choices: [
          { say: "What's it for?", to: "wool" },
          BYE ] },
        wool: { say: "A coat. I cut the one every winter, this time of year, whatever else is on the table. Go up and see, if you like. Two flights, the room with the lamp. Izel will show you anything else you want to see. She owes you, too: it was her that sent the carter off without a slip.", set: "coatRumour", choices: [ BYE ] },
        packs: { say: "Packs I have. A plain one, canvas, holds eight things more than your belt and pockets will. Or a rucksack: sixteen more, with a bedroll on top. Heavy, mind. If your back isn't up to it, you'll know by the bridge.", choices: [
          { say: "The plain pack.", to: "sold", send: "buy 1 pack" },
          { say: "The rucksack.", to: "sold", send: "buy 1 rucksack" },
          { say: "Not now.", to: "hi" } ] },
        sold: { say: "There. If you've one on already I've set it by your feet: swap them over in your own time. No, no coin. Bring it back full of something interesting.", choices: [
          { say: "Thank you.", to: "hi" },
          BYE ] },
        dress: { say: "I've most sizes of most people. Stand on the step, there, before the glass, and say what you'd like to see. I'll have it pinned on you before you've changed your mind.", choices: [
          { say: "What do I owe you?", to: "owe" },
          BYE ] },
        owe: { say: "Wear it out. Nobody ever does. They bring it back, or it comes back.", choices: [ BYE ] },
        once: { say: "Cloth comes down from the upper houses. Fine work, old work. The weave's tighter than anything the looms in town can do now. Nobody asks who wore it. I'd not ask either.", choices: [
          { say: "Fair enough.", to: "hi" },
          BYE ] },
        wear: { say: "Something that doesn't catch. The stairs past the first deck are all splinters and nails. And something dark. The lamps up there aren't lit for you.", choices: [
          { say: "Who are they lit for?", to: "lit" },
          BYE ] },
        lit: { say: "Couldn't say. They're lit, though. Every night. You can see them from the quay if the fog lifts.", when: [
          ["coatReplyDay", "Couldn't say. But there's one, low down on the canal side, that burns a little crooked. He never could trim a wick."],
          ["coatToldDay", "Somebody with small stitches. That's as much as I know, and I've known it a day, and I keep picking it up to look at."],
        ], choices: [ BYE ] },
        teo: { say: "Ah. You've been up. ... My boy went up nine years ago to tend the lamps. They take them small, for the narrow stairs. One season, they said, and the pay was good. He was eleven. I'd let the hem down that morning, so he'd have it to grow into.", set: ["teoKnown", "teoTold"], choices: [
          { say: "And the coats?", to: "nine" },
          { say: "I'm sorry.", to: "sorry" } ] },
        nine: { say: "He'll need one when he comes down. So each winter I guess how tall. I look at the lads on the quay, and I guess. It keeps my hand in.", choices: [
          { say: "Has there been any word?", to: "word" },
          { say: "I'm sorry.", to: "sorry" } ] },
        word: { say: "The lamps are lit. I take that as word.", choices: [ BYE ] },
        sorry: { say: "Whatever for? He's late. He was a dawdler from the day he was born.", choices: [ BYE ] },
        tell: { say: "... Go on.", when: [
          ["coatHeld", "... That's my blue. Give it here. Give it to me."],
        ], choices: [
          { say: "Give her the coat.", to: "told", if: "coatHeld", set: "coatTold", drop: ["coatHeld", "coatKept"] },
          { say: "A coat, in with the clothes. Izel has it.", to: "told", unless: "coatHeld", set: "coatTold", drop: "coatKept" },
          { say: "Nothing. I was mistaken.", to: "mistaken" } ] },
        mistaken: { say: "People often are, about cloth.", choices: [ BYE ] },
        told: { say: "That's my collar. That's my hem, let down. ... And that isn't. Look. Sleeves let out here, and again, and across the shoulders. That's not a child's coat any more. Somebody has been at this for years.", choices: [
          { say: "He grew.", to: "grew" },
          { say: "It came down, Isaura.", to: "down" } ] },
        grew: { say: "He grew. To here. ... I've had the shoulders wrong. All of them, look, all nine, I've had him his father's shape. Izel! Izel, the blue, and the long shears!", choices: [ BYE ] },
        down: { say: "I know what it means when it comes down. I've been unpicking what it means for thirty years. Mostly it means they've got something better. ... Let me have it tonight. I'll be sensible in the morning.", choices: [ BYE ] },
        strip: { say: "It's a strip of linen. It's ... collar, to shoulder, to wrist. Chest. Waist. Down the back, to the knee. In thread, in knots, the way I taught him, so he'd not need the letters. Hush a moment. I'm reading.", set: "coatReply", drop: "stripHeld", choices: [
          { say: "What does it say?", to: "says" },
          { say: "Leave her to it.", end: true } ] },
        says: { say: "It says he's as tall as the door. It says he's thin. And there's one knot here at the end that isn't a measure of anything. That's only how you finish off, so it won't come undone.", calm: 0.5, choices: [ BYE ] },
      },
    },

    "keeper-outfitter-izel": {
      name: "Izel, who sorts",
      start: "hi",
      nodes: {
        hi: { say: "Careful, that heap's sorted. It doesn't look sorted, but it is.", when: [
          ["coatReplyDay", "She sang. All morning. She doesn't know any songs, she just goes up and down. I've had to put wool in my ears."],
          [["coatBackDay", "!coatReply", "!stripHeld"], "It's come back. Not the coat. There was a strip of linen in the bottom basket, rolled up tight, and her mark on it. I can't give it to her. I've tried. You do it."],
          ["coatToldDay", "She was up all night. I thought she'd be crying. She was cutting. I could hear the shears through the wall."],
          ["coatSentDay", "It went up on the rope with the empties. I watched till I couldn't see the basket. That's a day gone. I'm not counting."],
        ], choices: [
          handIn("parcel"),
          { say: "Give it here, then.", to: "strip", if: "coatBackDay", unless: ["stripHeld", "coatReply"] },
          { say: "What is all this?", to: "what" },
          { say: "Whose were they?", to: "whose" },
          { say: "Is there something you're not showing me?", to: "hide", if: "coatRumour", unless: ["coatSeen", ...DONE] },
          { say: "About the coat under the table.", to: "coat", if: "coatSeen", unless: DONE },
          { say: "What's he like, the carter?", to: "marrec" },
          { say: "What do you do here?", to: "work" },
          BYE ] },
        parcel: { say: "Oh! Oh, thank you. That was me, I let him go without a slip. I'll put it where she'll find it, and I'll tell her it was you, and I'll tell her it was me. In that order.", set: "coatRumour", choices: [ BYE ] },
        what: { say: "What came down. Every seventh day there's baskets let down at the Tower's foot on a rope, and Marrec carts them here. Linen there, wool there, that's past saving, and that one I don't know what it is. It has five sleeves.", choices: [
          { say: "Who sends it?", to: "who" },
          { say: "What happens to it?", to: "happens" },
          BYE ] },
        who: { say: "There's a tag. There used to be a name on the tag, she says, and then a number, and now it's only a seal. It's always washed. That's what I think about. Somebody up there washes it first.", choices: [ BYE ] },
        happens: { say: "We take it apart, and it's somebody's coat again by the end of the week. You've probably got some on. Don't look like that. It's good cloth.", choices: [ BYE ] },
        whose: { say: "We don't ask. That's the rule. You look in the pockets, you put what you find in the bowl, and you don't ask.", choices: [
          { say: "What's in the bowl?", to: "bowl" },
          BYE ] },
        bowl: { say: "A ring that fits nobody. A button off something of ours, once. Mostly it's crumbs. I didn't know they'd have crumbs.", choices: [ BYE ] },
        marrec: { say: "He's all right till noon. After noon he's all right too, but the parcels aren't.", choices: [ BYE ] },
        work: { say: "I sweep, I sort, I hem. I'm let to cut linings. When I've cut a hundred linings that nobody can tell from hers I'm let to cut a coat. I'm on sixty-one.", when: [
          ["coatToldDay", "I'm let to cut coats now. She just handed me the shears. I'd only done sixty-one linings. I said so. She said the count was for her, not for me."],
        ], choices: [ BYE ] },
        hide: { say: "No. ... Who said so? Did she say so? ... It's under the table. Under the sack. I didn't steal it. I just haven't sorted it yet.", choices: [
          { say: "I'll look, then.", end: true } ] },
        coat: { say: "Keep your voice down. It came in the bottom basket, at midsummer. It's hers. I mean she made it. It's got her mark in the collar, and it's a little boy's, only somebody's let it out, and let it out again. I've been upstairs. I've seen what's on that rail. I can count.", set: ["coatsSeen", "coatRumour"], choices: [
          { say: "Why haven't you told her?", to: "why" },
          { say: "Who let it out?", to: "stitch" },
          { say: "Let me take it.", to: "take", unless: "coatHeld" },
          { say: "Best she never knows.", to: "keep" } ] },
        why: { say: "Because things come down. That's all they do. You tell me a kind way to say it and I'll go up there now.", choices: [
          { say: "What if it isn't what you think?", to: "stitch" },
          { say: "Let me take it.", to: "take", unless: "coatHeld" },
          { say: "Best she never knows.", to: "keep" } ] },
        stitch: { say: "Nobody here. I know all our hands. These are so small you have to hold it to the window. Nekane might know. She knows whose a stitch is the way you'd know a voice. But she'd want to know why I was asking.", choices: [
          { say: "Let me take it.", to: "take", unless: "coatHeld" },
          { say: "I'll ask her.", end: true },
          { say: "Best she never knows.", to: "keep" } ] },
        take: { say: "Under your own coat, then, and don't stop to talk on the stair. Whatever you do with it, do it so I don't have to have an opinion.", set: "coatHeld", choices: [ { say: "I'll be careful.", end: true } ] },
        keep: { say: "... All right. It can stay under the sack. I'll sort round it. I'm good at that.", choices: [
          { say: "That's best.", end: true, set: "coatKept", drop: "coatHeld" },
          { say: "No. Give me a day.", end: true } ] },
        strip: { say: "Take it, take it. It's got knots in. I think it's a sum.", set: "stripHeld", choices: [ { say: "I'll take it to her.", end: true } ] },
      },
    },

    "keeper-outfitter-nekane": {
      name: "Nekane, at the loom",
      start: "hi",
      nodes: {
        hi: { say: "If you've come to stand there, stand there. If you've come to talk, talk to the end of the row.", when: [
          ["coatReplyDay", "She's had me feel that strip of linen four times. I told her four times. It's a good knot."],
          ["coatToldDay", "So. She knows. The house is noisier. I don't mind it."],
        ], choices: [
          handIn("parcel"),
          { say: "What are you weaving?", to: "cloth" },
          { say: "Whose stitches are these?", to: "hand", if: "coatHeld", unless: "coatRead" },
          { say: "Could a word go up with it?", to: "word", if: ["coatHeld", "coatRead"] },
          { say: "Why do you work at night?", to: "night" },
          { say: "What's that loom tied to the post?", to: "strap" },
          BYE ] },
        parcel: { say: "On the bench. She'll be pleased. She'll pretend it's the wool.", choices: [ BYE ] },
        cloth: { say: "That one, folded at the end, came down. This is me trying to do it again. Eleven years. I have the count, and I have the colour, and it lies there like a wet dog. Whatever they're doing with their hands, they aren't doing it with hands like mine.", choices: [
          { say: "What's the pattern?", to: "pattern" },
          BYE ] },
        pattern: { say: "Steps, and a hook, and steps. It's on every old stone in this town, if you look low enough down. My grandmother said it was water going upstairs. My grandmother said a lot of things. It never repeats where you think it should.", choices: [ BYE ] },
        night: { say: "At night I take it apart. By day I put it together. In the morning there's sometimes a finger's width more than I left. I've stopped measuring. At my age you're glad of the help.", choices: [ BYE ] },
        strap: { say: "That's a loom. This is furniture. With that one you are the other end of it. You lean back, and the cloth knows how you are. Isaura's boy used to fall asleep in it.", choices: [
          { say: "Isaura has a boy?", to: "boy" },
          BYE ] },
        boy: { say: "Had, has. Up there with the lamps. Teo. He'd be twenty. He had good hands and no attention. Don't ask her about it in the winter, when she's cutting.", set: "teoKnown", choices: [ BYE ] },
        hand: { say: "Give it to me. No, the lining side. ... Well. That collar's Isaura's, anyone could see that. This, though. Small, and even, and it doubles back every ninth. Come here. Look at the old cloth, at the hem. Every ninth.", set: "coatRead", choices: [
          { say: "The same hand?", to: "same" },
          { say: "What does it mean?", to: "mean" } ] },
        same: { say: "The same way of having hands. That cloth is older than the bridge. So either somebody up there has lived a long while, or somebody up there is still teaching it. And taught it to someone minding a growing boy.", choices: [
          { say: "Should Isaura know?", to: "know" } ] },
        mean: { say: "It means that somebody measured him, twice, with a string, and he stood still for it. You don't let out a coat for a child you're not fond of. It's quicker to find a bigger coat.", choices: [
          { say: "Should Isaura know?", to: "know" } ] },
        know: { say: "I weave. ... You could tell her, and she'd have it, and that's the end of a thing. Or it could go back up, with a word in the hem where that one would find it. They unpick hems. I would. Then you'd have to wait, and I'm told that's hard.", choices: [
          { say: "Put a word in it.", to: "word" },
          { say: "I'll think about it.", end: true } ] },
        word: { say: "Not a word. Whoever it is may not have ours. ... I'd put in a bare thread, knotted for nothing, as long as a boy of eleven. Anyone who sews would know that for a question. Then give it to Marrec, for the empty basket. In the morning, before he's had his dinner.", choices: [
          { say: "Do it.", to: "sewn", unless: "coatThread", set: "coatThread" },
          { say: "Not yet.", end: true } ] },
        sewn: { say: "There. It took longer to thread the needle. Off you go.", choices: [ BYE ] },
      },
    },

    "keeper-outfitter-tomil": {
      name: "Tomil, the dyer",
      start: "hi",
      nodes: {
        hi: { say: "Don't touch the sides. Don't touch the middle, either. Blue's on the left, the red is madder, and the one that stinks is the expensive one.", choices: [
          handIn("parcel"),
          { say: "What's in the basin?", to: "snails" },
          { say: "Why is the house yellow?", to: "yellow" },
          { say: "Your hands are purple.", to: "hands" },
          BYE ] },
        parcel: { say: "That's my wool! I did that wool. She said it was coming back by way of the healer. I'll see she gets it, once my hands are dry.", set: "coatRumour", choices: [ BYE ] },
        snails: { say: "Snails. Off the moat wall, below the waterline, after dark, when nobody's fishing. You don't kill them. You bother them, and they weep on the thread, and it goes yellow, and green, and then the sun gets on it and it's purple till the end of the world. Then you put them back and say sorry.", choices: [
          { say: "You say sorry?", to: "sorry" },
          { say: "Who taught you?", to: "taught" },
          BYE ] },
        sorry: { say: "My aunt said it, and her lot before. It isn't in any language I've got. It might mean something else. The snails don't seem to mind.", choices: [ BYE ] },
        taught: { say: "My aunt. Her aunt. There's a row of cups cut in the wall down there, below the oldest stones, each one the size for one snail. Somebody was at this before there was a town to sell to.", choices: [ BYE ] },
        yellow: { say: "That's what was left in the vat. Next spring it'll be whatever's left next spring. It was plum when I was a boy. If you scratch by the door you can go back to my grandfather.", choices: [ BYE ] },
        hands: { say: "They'll bury me with them. My wife says she'd know me in the dark, but it's not the colour she means.", choices: [ BYE ] },
      },
    },

    "keeper-outfitter-benat": {
      name: "Benat, the cobbler",
      start: "hi",
      nodes: {
        hi: { say: "Let me see the soles before you open your mouth. ... Hm. You walk on the outsides. You're expecting to be pushed.", choices: [
          { say: "Can you tell all that?", to: "tell" },
          { say: "Whose are the boots on the wall?", to: "wall" },
          { say: "What boots for the Tower?", to: "tower" },
          BYE ] },
        tell: { say: "Boots don't flatter. Wardens wear out the heel, standing. Climbers go at the toe. Isaura goes at the left knee and she thinks I don't know why there's a dent in the boards by the top window.", choices: [ BYE ] },
        wall: { say: "Left to be mended. There's a slip in each one, with a day on it to be called for. I mended them. I can't very well sell them. They're paid for.", choices: [
          { say: "How long do you keep them?", to: "keep" },
          BYE ] },
        keep: { say: "I built another shelf.", choices: [ BYE ] },
        tower: { say: "Old ones. Up there you want to feel the edge of the stair. And whatever comes down, mark you, it's never the boots. Coats, shirts, a glove. Thirty years, and I've not had one boot come down. I'd like to know what they're walking on.", choices: [ BYE ] },
      },
    },

    "keeper-outfitter-marrec": {
      name: "Marrec, the carter",
      start: "hi",
      nodes: {
        hi: { say: "Baskets in, baskets out. Sign there. No, you don't work here. Don't sign there.", when: [
          ["coatSentDay", "It went up. I tied it myself. I tie a good knot in the mornings."],
        ], choices: [
          { say: "This is for the empty basket.", to: "send", if: ["coatHeld", "coatThread"] },
          { say: "You left a parcel at the healer's.", to: "parcel", if: "parcelAsked" },
          { say: "Where do the baskets come from?", to: "baskets" },
          { say: "What goes up?", to: "up" },
          BYE ] },
        parcel: { say: "I left a parcel at a door with a lady behind it who tells you to sit down. There's two of those in this town. I say the blame's to be shared.", choices: [ BYE ] },
        baskets: { say: "Down the side. There's a beam sticks out, up where it's all fog, and a rope, and every seventh day there's seven baskets on the stones. I've never seen a hand. I shouted, once. The rope stopped. Just for a bit, like someone being polite. Then it went on up.", choices: [ BYE ] },
        up: { say: "Empties. And there's folk slip things in, I don't look. A loaf. A letter. A pair of socks, every seventh day, from one old boy on the Tanners' Stair. I'll say this. They never come back down, the socks.", choices: [ BYE ] },
        send: { say: "A coat. Going up? That's the wrong way for a coat. ... None of mine. Bottom basket, so it doesn't blow about. I haven't seen you, and I've never been sober. Go on.", choices: [
          { say: "Hand it over.", to: "sent", set: "coatSent", drop: ["coatHeld", "coatKept"] },
          { say: "Not yet.", end: true } ] },
        sent: { say: "Right you are. It'll be up before the lamps.", choices: [ BYE ] },
      },
    },

    "keeper-outfitter-amaia": {
      name: "A woman at the baskets",
      start: "hi",
      nodes: {
        hi: { say: "Oh. I'm not in the way, am I? They let me look through before it's sorted. I'm very quick.", when: [
          ["amaiaKnown", "Not today."],
        ], choices: [
          { say: "What are you looking for?", to: "what", unless: "amaiaKnown" },
          { say: "Not today?", to: "good", if: "amaiaKnown" },
          BYE ] },
        what: { say: "A green shirt. My brother's. It has a burn on the cuff, here, from the stove, and he would never let me cut it off. He went up at the thaw.", set: "amaiaKnown", choices: [
          { say: "I hope you find it.", to: "hope" },
          { say: "Is it there?", to: "good" } ] },
        hope: { say: "Do you? I come every morning so that I can not find it.", choices: [ BYE ] },
        good: { say: "No. So that's all right, isn't it? That's today seen to. I'll have my breakfast.", choices: [ BYE ] },
      },
    },

    "keeper-outfitter-climber": {
      name: "A climber, being pinned",
      start: "hi",
      nodes: {
        hi: { say: "Can't turn round. She's got pins in. Are you looking at the back? Does it look like a proper climber's?", choices: [
          { say: "It looks very proper.", to: "proper" },
          { say: "When do you go up?", to: "when" },
          { say: "It looks like someone else's.", to: "else" } ] },
        proper: { say: "It's got a pocket on the inside for coming back with something. I asked for it specially.", choices: [ BYE ] },
        when: { say: "Tomorrow. I was going yesterday, but there was the hem. She's found something wrong with it three days running. Do you think she's any good?", choices: [
          { say: "I think she's very good.", to: "good" },
          BYE ] },
        good: { say: "Well, I hope she's done by the end of the week. They say it's better to go before you've thought about it.", choices: [ BYE ] },
        else: { say: "It was. She said so. She said he'd not grudge it.", choices: [ BYE ] },
      },
    },

    // ---- things to look at
    "thing-outfitter-glass": {
      name: "The glass",
      start: "hi",
      nodes: {
        hi: { say: "Three leaves of old glass, a little green. You are in it, more or less, with a pin cushion's worth of advice waiting behind you.", choices: [
          { say: "Try on something else.", to: "cut" },
          { say: "Change the colour of it.", to: "dye" },
          { say: "Change the trim.", to: "trim" },
          { say: "That will do.", end: true } ] },
        cut: { say: "What shall it be? If you've armour on, the cloth goes under it, and shows where the armour doesn't.", choices: [
          { say: "A working smock and hose.", to: "cut", wear: { outfit: "peasant", kit: "dyed" } },
          { say: "A long robe, belted.", to: "cut", wear: { outfit: "chiton", kit: "dyed" } },
          { say: "Traveller's wraps.", to: "cut", wear: { outfit: "nomad", kit: "dyed" } },
          { say: "A hooded mantle.", to: "cut", wear: { outfit: "druid", kit: "dyed" } },
          { say: "Hill furs.", to: "cut", wear: { outfit: "barbarian", kit: "none" } },
          { say: "Nothing. As you came.", to: "cut", wear: { outfit: "none", kit: "none" } },
          { say: "That's the one.", to: "hi" } ] },
        dye: { say: "Tomil's colours, all of them, on a ring of scraps by the frame.", choices: [
          ...[["Madder red.", "madder"], ["Woad blue.", "woad"], ["Weld yellow.", "weld"], ["Green.", "green"], ["Plain linen.", "linen"], ["Black.", "black"], ["Murrey, off the snails.", "murrey"], ["Russet.", "russet"]].map(([say, dye]) => ({ say, to: "dye", wear: { dye, kit: "dyed" } })),
          { say: "That's the one.", to: "hi" } ] },
        trim: { say: "And round the edges?", choices: [
          ...[["Madder red.", "madder"], ["Woad blue.", "woad"], ["Weld yellow.", "weld"], ["Green.", "green"], ["Plain linen.", "linen"], ["Black.", "black"], ["Murrey, off the snails.", "murrey"], ["Russet.", "russet"]].map(([say, trim]) => ({ say, to: "trim", wear: { trim, kit: "dyed" } })),
          { say: "That's the one.", to: "hi" } ] },
      },
    },
    "thing-outfitter-table": {
      name: "The sorting table",
      start: "hi",
      nodes: {
        hi: { say: "Shirts with shirts. A brass bowl, with what was in the pockets: a ring, a button, some crumbs. Each basket's tag has been cut off and kept, and each tag has only a seal on it. Under the table there is a sack that is lying a little too neatly.", when: [
          [["coatSeen", "coatTold"], "Shirts with shirts. The bowl. Under the table, the sack, folded, with nothing under it."],
          [["coatSeen", "coatSent"], "Shirts with shirts. The bowl. Under the table, the sack, folded, with nothing under it."],
        ], choices: [
          { say: "Lift the sack.", to: "coat", unless: ["coatHeld", "coatTold", "coatSent"] },
          { say: "Look at a tag.", to: "tag" },
          leave() ] },
        tag: { say: "Lead, the size of a thumbnail. Steps, and a hook, and steps. On the back somebody has scratched a small, straight line. There is one on every tag, as if to say: that's one.", choices: [ leave() ] },
        coat: { say: "A boy's coat, in good blue wool, with a linen collar. Isaura's mark is in the neck. The hem has been let down. The sleeves have been let out, and later let out again, and the shoulders once, in stitches so small that you find them with your thumb before you see them. It has been washed.", set: "coatSeen", choices: [
          { say: "Put the sack back.", end: true },
          { say: "Take it.", to: "take", if: "teoKnown" } ] },
        take: { say: "It folds up very small. It would be a tight fit now on whoever wore it last.", set: "coatHeld", choices: [ { say: "Go quietly.", end: true } ] },
      },
    },
    "thing-outfitter-slate": {
      name: "A slate",
      start: "hi",
      nodes: {
        hi: { say: "Chalked in a round, careful hand. Baskets, seven. Shirts, forty. Coats, eleven. Gloves, nineteen: odd. Under it, in another hand: Izel, nineteen can't be right. Under that, in the first: it was.", choices: [
          { say: "Read the corner.", to: "corner" },
          leave() ] },
        corner: { say: "Very small, at the bottom, and half rubbed out: blue coat, 1. Then: not sorted.", set: "coatRumour", choices: [ leave() ] },
      },
    },
    "thing-outfitter-coats": {
      name: "Nine coats",
      start: "hi",
      nodes: {
        hi: { say: "Nine coats on one rail, blue, with linen collars. They are all the same coat. The first would fit a boy of twelve. Each one after it is a little longer than the last. None of them has ever been worn. The peg before the first one is empty.", set: "coatsSeen", when: [
          ["coatReplyDay", "Nine coats on one rail, blue, with linen collars. Every one has been chalked at the shoulder: in, and in, and in. On the table there is a tenth, half cut, and a strip of knotted linen is pinned all along it."],
          ["coatToldDay", "Nine coats on one rail, blue, with linen collars. Every one has been chalked at the shoulder: in, and in, and in. On the table there is a tenth, half cut. It is a good deal longer than the ninth."],
        ], choices: [
          { say: "Look at the door frame.", to: "frame" },
          leave("Leave them.") ] },
        frame: { say: "Eight short lines in ink, one above the other, and a date by each. They stop about as high as your ribs. Above them somebody has gone on in chalk, nine more, and rubbed each out a little, and drawn it again.", choices: [ leave("Leave them.") ] },
      },
    },
    "thing-outfitter-loom": {
      name: "The cloth on the loom",
      start: "hi",
      nodes: {
        hi: { say: "Two cloths. The old one, folded over the near beam, is so fine it moves when you breathe. The new one is very good. Beside the old one it looks like a drawing of cloth.", choices: [
          { say: "Look at the old one's hem.", to: "hem" },
          leave() ] },
        hem: { say: "Eight small stitches and then one that doubles back. Eight, and one that doubles back. All the way round, and it comes out even.", when: [
          ["coatSeen", "Eight small stitches and then one that doubles back. You have seen that before, on the inside of a sleeve."],
        ], choices: [ leave() ] },
      },
    },
    "thing-outfitter-snails": {
      name: "The basin",
      start: "hi",
      nodes: {
        hi: { say: "Sea water in a stone basin. Fifteen snails, going about their business with great dignity. The stone is far older than the room. It has worn to the shape of a great many wrists.", choices: [
          { say: "Say sorry.", to: "sorry" },
          leave("Leave them.") ] },
        sorry: { say: "Nobody hears. One of them draws in, and then, after a while, comes out again.", calm: 0.3, choices: [ leave("Leave them.") ] },
      },
    },
    "thing-outfitter-yard": {
      name: "An iron rule in the wall",
      start: "hi",
      nodes: {
        hi: { say: "The town's yard, let into the wall for anyone to try a cloth against. The brass ends have been touched so often that they shine. Cut beside it in the stone: IF YOU DOUBT US, MEASURE.", choices: [
          { say: "Look closer.", to: "closer" },
          leave() ] },
        closer: { say: "There is an older measure under it, cut in the stone itself, worn nearly flat. It is longer by a hand. Whoever used it had longer arms, or was more generous.", choices: [ leave() ] },
      },
    },
  }, {
    "keeper-outfitter-izel": {
      shaken: "You're shaking. Sit on the heap. It's soft. I'll sort it again.",
      hollow: "You look like one of the ones with nothing in the pockets.",
      cruel: "Isaura! ... Isaura's coming.",
      hungry: { say: "We're shut. We're shut!", shun: true },
      ruthless: "That's blood. Cold water, and salt. Not hot. Everybody does hot.",
      kind: "I like you. I'm putting that in the bowl.",
    },
    "keeper-outfitter-nekane": {
      shaken: "Hold this thread. No, just hold it. Good. Now you're useful.",
      hollow: "Dropped a stitch somewhere, haven't you. It can be picked up.",
      cruel: "I've scissors, and I'm old, and nobody would say a word.",
      kind: "Hm. You've a light step.",
    },
    "keeper-outfitter-tomil": {
      shaken: "Breathe through your mouth. That's the vat, that's not you. Well, it's some of it you.",
      cruel: "Mind that edge. It'd be a shame, a face like that, and blue.",
      ruthless: "I can get most things out of cloth. I'd not manage that.",
    },
    "keeper-outfitter-benat": {
      shaken: "Your laces are undone. Sit. I'll do them.",
      hollow: "You came in without a sound. I don't care for that in a customer.",
      cruel: "I make two of everything, and I'd still not be sorry to lose you.",
      kind: "Even wear, both sides. That's rare.",
    },
    "keeper-outfitter-amaia": { hollow: "Did you ... were you up there? Did you see a green shirt?" },
  });

  // ---- what can be looked at, what they say to each other
  const ISAURA = ["keeper-outfitter", "Isaura"], IZEL = ["keeper-outfitter-izel", "Izel"], NEKANE = ["keeper-outfitter-nekane", "Nekane"], TOMIL = ["keeper-outfitter-tomil", "Tomil"], BENAT = ["keeper-outfitter-benat", "Benat"], MARREC = ["keeper-outfitter-marrec", "Marrec"], CLIMBER = ["keeper-outfitter-climber", "The climber"];
  window.Tale.add({
    things: [
      { key: "thing-outfitter-glass", at: [24.25, 1.35, 202.5], name: "stand at the glass", busy: ["dais", "mirror"] },
      { key: "thing-outfitter-table", at: [26.2, 0.95, 201.4], name: "look over the sorting table", busy: ["sort"] },
      { key: "thing-outfitter-slate", at: [25.85, 1.55, 197.9], name: "read the slate" },
      { key: "thing-outfitter-coats", at: [23.75, F2 + 1.2, 202.1], name: "look at the coats", busy: ["coats"] },
      { key: "thing-outfitter-loom", at: [28.6, F1 + 0.95, 204.2], name: "look at the cloth", busy: ["weave"] },
      { key: "thing-outfitter-snails", at: [25.05, 0.95, 206.9], name: "look in the basin", busy: ["basin"] },
      { key: "thing-outfitter-yard", at: [23.4, 1.27, 196.1], name: "read the iron rule" },
    ],
    heard: [
      { id: "of-knots", who: [ISAURA, IZEL], if: "coatReplyDay", lines: [[0, "In at the shoulder. A finger. No, half."], [1, "You said a finger on the last one."], [0, "I was wrong on the last one. Isn't it wonderful?"]] },
      { id: "of-shears", who: [ISAURA, IZEL], if: "coatToldDay", lines: [[1, "Shall I put the old ones away? The nine?"], [0, "Whatever for? There's nine lads on this quay with no coat."], [1, "... I'll get the ladder."]] },
      { id: "of-goodcut", who: [ISAURA, IZEL], unless: ["coatTold", "coatReply"], set: "coatRumour", lines: [[0, "What's that you've got under the table?"], [1, "Nothing. Rags."], [0, "Rags go in the heap."], [1, "It's ... special rags."], [0, "Is it a cat again?"]] },
      { id: "of-hem", who: [IZEL, CLIMBER], lines: [[1, "Is it nearly done?"], [0, "She says to do the hem again."], [1, "You did it again yesterday."], [0, "Hold your arms up."]] },
      { id: "of-climber", who: [ISAURA, CLIMBER], lines: [[1, "Will it be warm enough? Up there?"], [0, "It'll be warm enough if you're back by winter."], [1, "It's only a season."], [0, "Yes. That's what it is. Stand straight, love."]] },
      { id: "of-boot", who: [ISAURA, BENAT], lines: [[1, "That's another shelf full."], [0, "Give it till spring."], [1, "You said that about the first shelf."], [0, "And I was right. It came to spring."]] },
      { id: "of-slip", who: [IZEL, MARREC], lines: [[1, "Seven down, seven to go up."], [0, "There's eight here."], [1, "Then one of 'em's had a baby. Sign."]] },
      { id: "of-rope", who: [IZEL, MARREC], if: "heard-of-slip", lines: [[0, "Do you ever look up? When the rope goes?"], [1, "I looked once."], [0, "And?"], [1, "It's a long way to be looked back at from."]] },
      { id: "of-vat", who: [NEKANE, TOMIL], lines: [[0, "This purple's off."], [1, "It's the same as the last purple."], [0, "Then the last one was off."], [1, "You've been looking at that rag from upstairs again. Nobody can dye like that. I don't believe it is dye."]] },
      { id: "of-supper", who: [IZEL, NEKANE], lines: [[0, "Who sits there? At the end."], [1, "Nobody."], [0, "It's got a cushion."], [1, "He was short."]] },
    ],
    dawns: { coatSentDay: "coatBackDay", coatSent: "coatSentDay", coatTold: "coatToldDay", coatReply: "coatReplyDay" },
  });
  return H;
})();
