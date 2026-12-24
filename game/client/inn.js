// The inn's people (the Tower town's inn on Hall Square, tools/tower-inn.py):
// the ways through the house, where someone can be in it, and its people
// with their days. How they get about and hold themselves is house.js's
// (window.Inn is the house it makes of these).
window.Inn = (() => {
  const G = 0.15, F1 = 4.35, F2 = 7.85, C = -2.9; // the floors (m), the cellar's
  // The ways through the house: a node's x, floor and z (game metres)
  const N = {
    // outside
    square: [-13.2, 0, 200.65], step: [-15.4, 0.1, 200.65],
    yardOut: [-28.45, 0, 215.8],
    // the taproom
    door: [-17.9, G, 200.65], aisleE: [-21.5, G, 200.05], aisleW: [-26.0, G, 199.9], west: [-28.2, G, 200.0],
    barE: [-19.0, G, 203.95], barEnd: [-18.55, G, 205.4], behindE: [-19.2, G, 206.1],
    barW: [-27.9, G, 203.8], byStairs: [-27.9, G, 206.3], stairDoor: [-29.05, G, 206.75], snug: [-29.6, G, 202.8], fire: [-29.9, G, 204.3],
    middle: [-31.9, G, 201.6], booths: [-34.6, G, 201.3], boothS: [-34.6, G, 198.9],
    // the stair hall and the kitchen
    hall: [-29.05, G, 208.45], foot: [-30.38, G, 208.55], flight1: [-30.38, 2.25, 212.3], half1: [-30.38, 2.25, 212.9], half1b: [-31.72, 2.25, 212.9],
    kitchenDoor: [-33.45, G, 208.5], kitchen: [-33.4, G, 209.9], yard: [-29.1, G, 212.9], yardDoor: [-28.45, G, 213.4],
    // the first floor
    top1: [-31.72, F1, 208.55], hall1: [-29.05, F1, 208.45], in1: [-29.05, F1, 206.6], gallery: [-27.4, F1, 203.0], rail: [-27.35, F1, 205.1],
    corr1: [-27.35, F1, 201.2], corr1a: [-29.65, F1, 201.2], corr1b: [-31.85, F1, 201.2], corr1c: [-35.65, F1, 201.2],
    in_1: [-29.75, F1, 199.75], in_2: [-31.85, F1, 202.7], in_3: [-35.95, F1, 199.85], in_bunks: [-33.5, F1, 208.5], bunksM: [-34.2, F1, 209.7],
    // the second
    foot2: [-30.38, F1, 208.75], half2: [-30.38, 6.1, 212.7], half2b: [-31.72, 6.1, 212.7], flight2: [-31.72, F2, 209.3], top2: [-31.72, F2, 208.7], hall2: [-29.05, F2, 208.45],
    in2: [-29.05, F2, 206.7], corr2: [-29.05, F2, 202.05], corr2w: [-30.85, F2, 202.05], corr2s: [-33.05, F2, 202.05], corr2a: [-29.45, F2, 202.05],
    corr2b: [-24.85, F2, 202.05], corr2c: [-26.45, F2, 202.05], corr2d: [-20.35, F2, 202.05], corr2e: [-22.05, F2, 202.05],
    in_wenna: [-31.0, F2, 203.8], in_study: [-33.1, F2, 200.4], in_4: [-29.5, F2, 200.4], in_5: [-24.95, F2, 200.4], in_6: [-26.4, F2, 203.8], in_parlour: [-20.45, F2, 203.9], in_7: [-22.05, F2, 200.4], in_7b: [-20.3, F2, 200.15],
    in_loft: [-33.6, F2, 208.5],
    // the cellar: the stair under the stair, the casks, the crews' night room, the drain
    cellarTop: [-31.72, G, 208.7], cellarSill: [-31.72, G, 209.2], cellarFoot: [-31.72, C, 212.45], cellarTurn: [-31.6, C, 213.0], casks: [-29.75, C, 212.5], casksN: [-29.55, C, 208.5],
    nightIn: [-29.55, C, 206.6], nightW: [-28.5, C, 202.5], coalsN: [-27.2, C, 201.5], coalsE: [-26.7, C, 202.45], hoard: [-31.0, C, 202.4],
    cardN: [-24.0, C, 200.85], cardE: [-22.75, C, 202.45], cardS: [-24.0, C, 204.2], deskIn: [-20.95, C, 206.2], drainIn: [-23.8, C, 198.6], drainBend: [-23.8, C, 195.8], drain: [-18.4, C, 195.8],
  };
  // [from, to, door passed]
  const WAYS = [
    ["quayM", "square"], ["square", "step"], ["step", "door", "front"],
    ["door", "aisleE"], ["aisleE", "aisleW"], ["aisleW", "west"], ["door", "barE"], ["barE", "barEnd"], ["barEnd", "behindE"], ["barE", "barW"],
    ["west", "barW"], ["barW", "byStairs"], ["byStairs", "stairDoor"], ["barW", "snug"], ["west", "snug"], ["snug", "fire"], ["snug", "middle"], ["middle", "booths"], ["booths", "boothS"],
    ["stairDoor", "hall", "stairs"], ["hall", "foot"], ["foot", "flight1"], ["flight1", "half1"], ["half1", "half1b"], ["half1b", "top1"], ["foot", "kitchenDoor", "kitchen"], ["kitchenDoor", "kitchen"],
    ["hall", "yard"], ["yard", "yardDoor"], ["yardDoor", "yardOut", "yard"],
    ["top1", "hall1"], ["hall1", "in1"], ["in1", "rail"], ["rail", "gallery"], ["gallery", "corr1"], ["corr1", "corr1a"], ["corr1a", "corr1b"], ["corr1b", "corr1c"],
    ["corr1a", "in_1", "room-1"], ["corr1b", "in_2", "room-2"], ["corr1c", "in_3", "room-3"], ["top1", "in_bunks", "bunks"], ["in_bunks", "bunksM"],
    ["hall1", "foot2"], ["top1", "foot2"], ["foot2", "half2"], ["half2", "half2b"], ["half2b", "flight2"], ["flight2", "top2"], ["top2", "hall2"], ["hall2", "in2"], ["in2", "corr2"],
    ["corr2", "corr2w"], ["corr2w", "corr2s"], ["corr2", "corr2a"], ["corr2", "corr2c"], ["corr2c", "corr2b"], ["corr2b", "corr2e"], ["corr2e", "corr2d"],
    ["corr2w", "in_wenna", "wenna"], ["corr2s", "in_study", "study"], ["corr2a", "in_4", "room-4"], ["corr2b", "in_5", "room-5"], ["corr2c", "in_6", "room-6"], ["corr2e", "in_7", "room-7"], ["in_7", "in_7b"], ["corr2d", "in_parlour", "parlour"], ["top2", "in_loft", "loft"],
    ["foot", "cellarTop"], ["cellarTop", "kitchenDoor", "kitchen"], ["cellarTop", "cellarSill", "cellar"], ["cellarSill", "cellarFoot"], ["cellarFoot", "cellarTurn"], ["cellarTurn", "casks"], ["casks", "casksN"], ["casksN", "nightIn", "night"],
    ["nightIn", "nightW"], ["nightW", "hoard"], ["nightW", "coalsN"], ["coalsN", "coalsE"], ["coalsE", "cardN"], ["cardN", "cardE"], ["cardE", "cardS"], ["cardS", "deskIn"], ["cardN", "drainIn"], ["drainIn", "drainBend"], ["drainBend", "drain"],
  ];
  const N_ = -Math.PI, S_ = 0, E_ = -Math.PI / 2, W_ = Math.PI / 2; // facing +z, -z, +x, -x
  // Where someone can be: the node it is reached from, x, floor, z, yaw,
  // and how (stand, sit: a bench or chair, stool: a bar stool, lie: a bed,
  // the yaw the way the feet point from the pillow). `lift` raises a lying body's bed.
  const SPOTS = {
    goneN: ["yardOut", -28.45, 0, 215.8, 0, "away"],
    bar0: ["barE", -19.93, G, 204.39, N_, "stool"], bar1: ["barE", -20.7, G, 204.39, N_, "stool"], bar2: ["barE", -22.36, G, 204.39, N_, "stool"], bar3: ["barW", -24.02, G, 204.39, N_, "stool"], bar4: ["barW", -25.67, G, 204.39, N_, "stool"],
    keep: ["behindE", -25.0, G, 206.0, S_, "stand"], tap: ["behindE", -21.6, G, 206.0, S_, "stand"],
    long1: ["aisleE", -22.8, G, 199.07, S_, "sit"], long2: ["aisleW", -24.4, G, 199.07, S_, "sit"], long3: ["aisleE", -23.2, G, 201.03, N_, "sit"], long4: ["aisleW", -24.7, G, 201.03, N_, "sit"],
    long5: ["barW", -24.4, G, 202.47, S_, "sit"], long6: ["barE", -22.9, G, 202.47, S_, "sit"],
    round: ["door", -20.3, G, 201.95, N_, "sit"], bills: ["aisleW", -26.62, G, 199.85, N_, "stand"], stage: ["door", -19.6, G + 0.28, 198.8, N_ + 0.5, "stand"],
    window: ["west", -28.6, G, 198.65, S_, "sit"], dice1: ["west", -29.8, G, 200.4, W_, "sit"], dice2: ["middle", -31.4, G, 200.4, E_, "sit"], dice3: ["west", -30.6, G, 199.62, N_, "sit"], // (the third stool's the player's: dice.js)
    fireN: ["fire", -31.1, G, 206.55, S_, "sit"], settle: ["fire", -31.2, G, 203.75, N_, "sit"], warm: ["fire", -31.6, G, 205.2, W_, "stand"], fireC: ["fire", -28.95, G, 205.2, W_, "sit"],
    booth0: ["boothS", -36.3, G, 198.5, S_, "sit"], booth1: ["booths", -36.3, G, 200.82, S_, "sit"], booth2: ["booths", -36.3, G, 201.75, N_, "sit"],
    cook: ["kitchen", -35.1, G, 209.7, S_, "stand"], chop: ["kitchen", -34.6, G, 211.75, S_, "stand"],
    gal0: ["rail", -25.72, F1, 205.95, E_, "sit"], gal1: ["rail", -24.28, F1, 205.95, W_, "sit"], gal2: ["rail", -22.12, F1, 205.95, E_, "sit"], look: ["rail", -27.1, F1, 204.2, E_, "stand"],
    bed1: ["in_1", -32.35, F1, 197.8, N_, "lie"], bed2: ["in_2", -32.9, F1, 206.2, S_, "lie"], bed3: ["in_3", -34.2, F1, 197.8, N_, "lie"], bath: ["corr1c", -35.65, F1, 201.2, 0, "stand"],
    bunkA: ["bunksM", -37.05, F1, 212.75, S_, "lie", 0.0], bunkB: ["bunksM", -33.5, F1, 212.75, S_, "lie", 0.0],
    bedW: ["in_wenna", -32.7, F2, 206.2, S_, "lie"], bed4: ["in_4", -31.1, F2, 197.8, N_, "lie"], bed5: ["in_5", -27.0, F2, 197.8, N_, "lie"], bed6: ["in_6", -27.4, F2, 206.2, S_, "lie"],
    desk: ["in_study", -35.6, F2, 198.25, S_, "sit"], pace: ["in_study", -33.0, F2, 199.4, E_, "stand"], armchair: ["in_study", -34.3, F2, 199.9, W_, "sit"],
    bed7: ["in_7b", -19.0, F2, 197.8, N_, "lie"], laid1: ["in_7", -21.25, F2, 199.3, W_, "sit"], laid2: ["in_7", -22.7, F2, 198.8, E_, "sit"],
    books: ["in_parlour", -21.9, F2, 205.0, W_, "stand"], wing1: ["in_parlour", -18.7, F2, 206.5, E_, "sit"], wing2: ["in_parlour", -18.8, F2, 203.9, E_, "sit"],
    goneD: ["drain", -18.4, C, 195.8, W_, "away"], card1: ["cardN", -24.45, C, 201.6, N_, "sit"], card2: ["cardN", -23.55, C, 201.6, N_, "sit"], card3: ["cardS", -24.45, C, 203.3, S_, "sit"], card4: ["cardS", -23.57, C, 203.3, S_, "sit"],
    tally: ["deskIn", -20.1, C, 206.15, S_, "sit"], coals: ["nightW", -27.5, C, 203.35, S_, "sit"], haul: ["hoard", -31.5, C, 203.2, W_, "stand"], lookout: ["drainIn", -23.3, C, 198.3, S_, "stand"],
    loft1: ["in_loft", -37.1, F2, 212.75, S_, "lie"], loft2: ["in_loft", -35.45, F2, 212.75, S_, "lie"],
  };
  // The people. `name` finds their talk (talk.js); `day` in hours. `turns`:
  // [flag, day], the day kept instead once that flag of the inn's stories
  // is set (tale.js), the first that holds.
  const AWAY = [[0, "goneN"]], DOWN = [[0, "goneD"]], OUT = [[0, "goneE"]];
  const CAST = [
    { name: "keeper-inn", form: 1, outfit: "peasant", dye: "murrey", trim: "linen", day: [[0.5, "bedW"], [6.3, "keep"], [14, "fireN"], [15.7, "keep"], [20.5, "bills"], [20.8, "keep"]] },
    { name: "keeper-inn-barkeep", form: 0, outfit: "peasant", dye: "green", trim: "linen", day: [[3, "loft1"], [10.5, "tap"]] },
    { name: "keeper-inn-cook", form: 1, outfit: "peasant", dye: "linen", trim: "madder", day: [[4.8, "cook"], [9, "chop"], [10.5, "cook"], [15, "fireC"], [16, "cook"], [21.5, "loft2"]] },
    { name: "keeper-inn-porter", form: 0, outfit: "nomad", dye: "black", trim: "russet", day: [[0.6, "keep"], [3, "fireC"], [4, "keep"], [6.1, "goneN"], [22, "bar4"]] },
    { name: "keeper-inn-scholar", form: 0, outfit: "druid", dye: "woad", trim: "linen", day: [[1.5, "bed5"], [9, "long5"], [10, "desk"], [13, "books"], [14.5, "pace"], [16, "desk"], [19, "gal0"], [20.5, "desk"]],
      turns: [["pageWennaDay", [[0, "goneS"]]], ["pageCorvinDay", [[2, "bed5"], [10, "long5"], [14, "desk"], [18.6, "bar3"], [23.4, "desk"]]]] },
    { name: "keeper-inn-widow", form: 1, outfit: "chiton", dye: "black", trim: "linen", day: [[4, "bed4"], [8, "window"], [11, "wing1"], [16, "look"], [17.5, "window"], [21, "settle"], [23, "wing2"]],
      // (gone up after him; or no more need of the window; or watching a hand from the rail)
      turns: [["ringTrueDay", [[0, "goneS"]]], ["ringAldisDay", [[4, "bed4"], [8, "booth1"], [11, "wing1"], [16, "gal1"], [18, "long5"], [20.7, "settle"], [23, "wing2"]]], ["ringJossDay", [[4, "bed4"], [8, "window"], [11, "wing1"], [16, "window"], [20.9, "look"], [23, "wing2"]]]] },
    { name: "keeper-inn-sergeant", form: 0, outfit: "peasant", dye: "madder", trim: "black", kit: "light", day: [[0, "goneE"], [12, "bar1"], [13, "goneE"], [18.2, "long3"], [21, "bar1"], [23.5, "goneE"]] },
    { name: "keeper-inn-singer", form: 1, outfit: "chiton", dye: "weld", trim: "madder", day: [[1.5, "bed6"], [12, "gal2"], [14, "goneS"], [18, "bar0"], [19.5, "stage"], [21, "round"], [21.7, "stage"], [23.5, "bar0"]] },
    { name: "keeper-inn-booth", form: 0, outfit: "nomad", dye: "black", trim: "black", day: [[0, "booth2"], [4.5, "goneN"], [21.5, "booth2"]],
      turns: [["sevenSoldDay", AWAY], ["sevenNamedDay", [[0, "goneN"], [19.8, "bar3"], [23.6, "goneN"]]], ["pageCorvinDay", AWAY], ["sevenKeptDay", AWAY]] },
    // (the seventh room's: in by the yard once the house is abed, out before the bread)
    { name: "keeper-inn-seventh", form: 1, outfit: "chiton", dye: "woad", trim: "black", day: [[0.2, "laid1"], [2.4, "bed7"], [4.5, "goneN"]],
      turns: [["sevenSoldDay", AWAY], ["sevenNamedDay", [[0, "bed7"], [7.2, "round"], [10, "goneE"], [15, "armchair"], [18, "round"], [20.7, "booth1"], [23.5, "bed7"]]], ["pageCorvinDay", AWAY], ["sevenKeptDay", [[2.4, "bed7"], [4.5, "goneN"], [22, "booth2"]]]] },
    { name: "keeper-inn-potboy", form: 0, outfit: "peasant", dye: "russet", trim: "linen", day: [[6.4, "warm"], [7.4, "long6"], [8.2, "chop"], [8.9, "settle"], [10.6, "bills"], [11.5, "chop"], [13.5, "long3"], [14.5, "look"], [15.9, "chop"], [17.8, "goneN"]], turns: [["pellGoneDay", AWAY]] },
    // the crews, who have the night room under the taproom: in by the drain
    // once the bar is loud, out before the bread. Paid off, their book-keeper
    // drinks upstairs with the ring on
    { name: "keeper-inn-rusk", form: 0, outfit: "nomad", dye: "madder", trim: "black", day: [[3.9, "goneD"], [22.9, "tally"], [1, "card4"], [2.4, "tally"]], turns: [["cellarHaskDay", DOWN], ["ringJossDay", [[0, "goneD"], [20.8, "long6"], [22.8, "goneD"]]]] },
    { name: "keeper-inn-maren", form: 1, outfit: "nomad", dye: "russet", trim: "linen", day: [[3.6, "goneD"], [23, "coals"]], turns: [["cellarHaskDay", DOWN], ["ringJossDay", DOWN]] },
    { name: "keeper-inn-teck", form: 0, outfit: "peasant", dye: "black", trim: "weld", day: [[4, "goneD"], [22.7, "lookout"], [0.5, "card3"], [2, "lookout"]], turns: [["cellarHaskDay", DOWN], ["ringJossDay", DOWN]] },
    { name: "keeper-inn-crew", form: 0, outfit: "nomad", dye: "black", trim: "black", day: [[3.8, "goneD"], [23.1, "haul"], [23.7, "card1"]], turns: [["cellarHaskDay", DOWN], ["ringJossDay", DOWN]] },
    { name: "keeper-inn-crew", form: 1, outfit: "peasant", dye: "russet", trim: "black", day: [[3.7, "goneD"], [23.2, "card2"], [2.6, "haul"]], turns: [["cellarHaskDay", DOWN], ["ringJossDay", DOWN]] },
    // the day's: carters and quay hands, a clerk, a traveller; the night's:
    // dicers, a climber who cannot sleep, a lamplighter off the rounds
    { day: [[7, "long1"], [8, "gone"], [11.6, "long1"], [13.4, "gone"], [17.2, "long1"], [19.4, "gone"]], dye: "russet" },
    { day: [[7.1, "long2"], [8.1, "gone"], [11.8, "long2"], [13.5, "gone"]], dye: "weld" },
    { day: [[11.7, "long4"], [13.2, "goneE"], [17.6, "long4"], [22, "goneE"]], turns: [["skyIn", [[11.7, "long4"], [22, "goneE"]]]] },
    { day: [[9, "fireC"], [11, "goneS"], [16, "bar3"], [18, "goneS"]], outfit: "chiton" },
    { day: [[8.5, "goneS"], [15.5, "settle"], [18.5, "long6"], [20.5, "bed1"]], outfit: "nomad" },
    { day: [[6.5, "goneS"], [18.8, "long2"], [21.5, "bunkB"]] },
    { name: "keeper-inn-itzal", form: 0, outfit: "nomad", day: [[3.5, "goneE"], [13.8, "dice1"], [17, "goneE"], [20.2, "dice1"]], dye: "black" },
    { name: "keeper-inn-zuri", form: 1, day: [[3.6, "gone"], [14, "dice2"], [16.9, "gone"], [20.4, "dice2"]], outfit: "peasant", dye: "weld", trim: "madder" },
    { day: [[5.5, "bunkA"], [13, "gone"], [22.5, "booth0"], [2, "warm"]] },
    { day: [[5, "bar2"], [6.3, "goneS"], [19.8, "bar2"], [20.6, "goneS"], [23, "bar2"], [0.2, "goneS"]], outfit: "druid" },
    // in out of the weather (main.js skyFrame), and off again when it clears
    { name: "keeper-inn-drover", form: 0, outfit: "nomad", dye: "russet", trim: "black", day: OUT, turns: [["skyIn", [[0, "goneE"], [7.9, "warm"], [23.6, "goneE"]]]] },
    { name: "keeper-inn-pilgrim", form: 1, outfit: "druid", dye: "linen", trim: "linen", day: OUT, turns: [["skyIn", [[0, "goneS"], [8.2, "booth0"], [21.8, "goneS"]]]] },
    { name: "keeper-inn-pilgrim", form: 0, outfit: "druid", dye: "linen", trim: "woad", day: OUT, turns: [["skySnow", [[0, "goneS"], [16.2, "fireN"], [23.5, "goneS"]]], ["skyWet", [[0, "goneS"], [11.4, "booth1"], [20.4, "goneS"]]]] },
    { day: OUT, dye: "black", turns: [["skyIn", [[0, "gone"], [8.4, "long1"], [11.4, "gone"], [13.9, "long1"], [16.9, "gone"], [19.9, "long1"], [23.4, "gone"]]]] },
    { day: OUT, dye: "woad", turns: [["skyIn", [[0, "goneS"], [8.7, "long2"], [11.7, "goneS"], [14, "long2"], [18.6, "goneS"]]]] },
    { day: OUT, outfit: "nomad", dye: "madder", turns: [["skyIn", [[0, "goneE"], [13.5, "bar1"], [20.6, "goneE"]]]] },
    { day: OUT, outfit: "chiton", dye: "woad", turns: [["skySnow", [[0, "gone"], [8.1, "bar4"], [21.4, "gone"]]]] },
  ];

  // Whether feet `p` (m) are in the house, its doorsteps and cellar with it
  const inside = (p) => p[1] > -4 && p[1] < 13 && p[0] > -39.2 && p[2] > (p[1] < -1 ? 194.9 : 195.3) && ((p[0] < -15.6 && p[2] < 208.7) || (p[0] < -26.6 && p[2] < 215.2));

  return window.House.add({ id: "inn", needs: "inn-hearth-warm", doors: "door-inn-", leaves: { front: ["front-half"] }, inside, nodes: N, ways: WAYS, spots: SPOTS, cast: CAST, beds: { innBed: "bed3", innBunk: "bunkB" } });
})();
