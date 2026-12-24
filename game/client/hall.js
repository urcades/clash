// The Hall at the head of Hall Square (tools/tower-hall.py): its rooms, its
// people with their days (house.js), what they say (talk.js) and what there
// is to look at and overhear (tale.js).
//
// Its stories. **The seal**: every going up needs a warrant, and every
// warrant the King's seal, which has not come down the stair for three
// stewards. The Hall has pressed its own since, from a stamp with a thumb's
// scar in it. There is one on Aldric's desk he has not sealed in eleven
// months; the name on it is his junior clerk's. Press it (sealPressed), burn
// the stamp (sealGone), or tell Ane (aneTold). **The roll** of the gone-up is
// read every dusk, the steward answering "present" for each. Markel, whom the
// roll has upstairs, came down on the ninth day, and has been the vault's
// night man since, as Hobb. His child comes every evening to hear him
// answered for. Sit them together (rollTwo) or have him struck out
// (hobbStruck). **The case** of Beltran and the goose, adjourned until the
// King's pleasure is known: take the middle seat (gooseFree, gooseGuilty).
// **Petitions** go down a chute; somebody answers them (petGorka, petKing,
// petWho). The next morning shows each (`...Day`, tale.js).
//
// What the clerks call the vault, the Moshkal, is Nahuatl's amoxcalli, "house
// of books", worn down, and is what the old room behind the grille was;
// "cuilo" is what is left of tlacuilo, the one who paints and writes. The
// number board counts as the Maya did: a bar for five, a dot for one, a shell
// for nothing, and each place twenty of the next.
(() => {
  const G = 0.15, M = 3.825, F1 = 7.5, V = -3.6, P = 1.66; // the floors; the portico's platform (m)
  const N = {
    // the square round its fountain, the portico, the two flights down into the loggia
    sqW: [-7.8, 0.16, 200], sqE: [7.8, 0.16, 200], sqW2: [-7.8, 0.16, 212.6], sqE2: [7.8, 0.16, 212.6], foot: [0, 0.16, 215.2], porch: [0, P, 218.4], porchN: [0, P, 222.4],
    inTop: [-2.06, P, 224.8], inFoot: [-2.06, 0.04, 227.4], outTop: [2.06, P, 224.8], outFoot: [2.06, 0.04, 227.4], inD: [-2.06, G, 229.7], outD: [2.06, G, 229.7],
    // the nave
    naveW: [-2.06, G, 231.9], naveE: [2.06, G, 231.9], naveNW: [-6.4, G, 231.9], naveNE: [6.35, G, 231.9], aisle1: [0, G, 233.3], rowW: [-4.75, G, 235.05], rowE: [4.75, G, 235.05], aisle2: [0, G, 235.05], aisle3: [0, G, 236.35], aisle4: [0, G, 237.65], front: [0, G, 239.6],
    frontW: [-4.7, G, 239.5], frontE: [3.6, G, 240.95], deskS: [-1.7, G, 240.9], roll: [-1.1, G, 242.55], rolls0: [-6.4, G, 235.0], wait0: [6.4, G, 235.0], pet0: [6.35, G, 240.95],
    // the rolls, their gallery
    rolls: [-8.1, G, 235.0], rollsS: [-8.0, G, 232.6], rup: [-8.35, G, 230.9], rtop: [-14.3, M, 230.95], gal1: [-14.3, M, 234], gal2: [-14.3, M, 244.8], gal3: [-8.4, M, 244.8], laneS: [-9.85, G, 236.3], lane2: [-9.85, G, 239.2], lane3: [-9.85, G, 241.2], laneN: [-9.85, G, 243.4], stackN: [-11.9, G, 241.0], stackW: [-13.9, G, 241.0],
    // the waiting room, the petitions
    wait: [8.6, G, 235.55], waitS: [8.6, G, 233.0], waitSE: [13.6, G, 233.0], waitM: [11.15, G, 235.55], waitE: [13.6, G, 235.55], hatch: [9.5, G, 238.2], waitNE: [13.3, G, 238.2],
    pet: [7.8, G, 240.85], petM: [8.9, G, 240.7],
    // the stair: up, and down
    up: [14.4, G, 239.2], half: [14.4, M, 244.95], half2: [12.7, M, 244.95], up2: [12.7, F1, 239.1], down: [12.7, G, 239.2], deep: [12.7, V, 244.95],
    // half way: the tea room, the beds
    tea: [11.15, M, 244.8], teaM: [9.9, M, 243.6], teaW: [8.5, M, 243.7], teaS: [8.55, M, 240.0], beds: [8.55, M, 238.2], bedsM: [9.8, M, 237.5], bedsN: [10.9, M, 234.3],
    // upstairs
    pass: [12.7, F1, 238.65], passW: [9.55, F1, 238.65], galE: [6.5, F1, 238.65], galSE: [6.5, F1, 231.0], galS: [0, F1, 230.9], galSW: [-6.5, F1, 231.0], galW: [-6.5, F1, 241.8],
    win: [0, F1, 229.0], winW: [-10.4, F1, 229.35], winWW: [-13.4, F1, 228.6], winE: [10.4, F1, 229.35], winEE: [13.4, F1, 228.6],
    court: [-8.1, F1, 241.8], courtM: [-10.6, F1, 238.5], courtA: [-10.87, F1, 234.2], courtB: [-10.87, F1, 231.6], courtS: [-11.45, F1, 231.0], courtS2: [-11.45, F1, 229.35], bench0: [-8.0, F1 + 0.18, 243.4], bench1: [-8.9, F1 + 0.36, 244.6],
    stew: [9.55, F1, 236.8], stewM: [10.7, F1, 234.8], stewS: [11.45, F1, 231.4], stewS2: [11.45, F1, 229.35], waxD: [8.75, F1, 238.65], wax: [8.75, F1, 240.4], waxM: [10.2, F1, 240.8], waxN: [10.1, F1, 244.3],
    // the vault, and what it was dug into
    vault: [10.6, V, 245.05], vaultE: [9.5, V, 243.2], vaultM: [9.45, V, 239.9], vault2: [5.7, V, 239.9], grille: [1.5, V, 240.1], old: [-1.2, V, 240.1], oldS: [-2.6, V, 238.3], oldW: [-7.3, V, 240.1],
  };
  const WAYS = [
    ["quayM", "sqW"], ["quayE", "sqE"], ["bridge", "sqE"], ["bridge", "sqW"], ["sqW", "sqW2"], ["sqE", "sqE2"], ["sqW2", "foot"], ["sqE2", "foot"], ["foot", "porch"], ["porch", "porchN"],
    ["porchN", "inTop"], ["inTop", "inFoot"], ["inFoot", "inD"], ["inD", "naveW"], ["porchN", "outTop"], ["outTop", "outFoot"], ["outFoot", "outD"], ["outD", "naveE"], ["inFoot", "outFoot"],
    ["naveW", "naveE"], ["naveW", "naveNW"], ["naveE", "naveNE"], ["naveW", "aisle1"], ["naveE", "aisle1"], ["aisle1", "aisle2"], ["aisle2", "aisle3"], ["aisle3", "aisle4"], ["aisle4", "front"], ["aisle2", "rowW"], ["aisle2", "rowE"], ["rowW", "rolls0"], ["rowE", "wait0"], ["naveNW", "rolls0"], ["naveNE", "wait0"],
    ["front", "frontW"], ["front", "frontE"], ["front", "deskS"], ["deskS", "roll"], ["frontE", "pet0"], ["rolls0", "rolls", "rolls"], ["wait0", "wait", "waiting"], ["pet0", "pet", "petitions"], ["pet", "petM"],
    ["rolls", "rollsS"], ["rollsS", "rup"], ["rup", "rtop"], ["rtop", "gal1"], ["gal1", "gal2"], ["gal2", "gal3"], ["rolls", "laneS"], ["laneS", "lane2"], ["lane2", "lane3"], ["lane3", "laneN"], ["lane3", "stackN"], ["stackN", "stackW"],
    ["wait", "waitS"], ["waitS", "waitSE"], ["wait", "waitM"], ["waitM", "waitE"], ["waitSE", "waitE"], ["wait", "hatch"], ["waitE", "waitNE"], ["hatch", "waitNE"], ["waitNE", "up"], ["waitNE", "down"],
    ["up", "half"], ["half", "half2"], ["half2", "up2"], ["up2", "pass"], ["down", "deep"], ["deep", "vault", "vault"],
    ["half2", "tea", "tea"], ["tea", "teaM"], ["teaM", "teaW"], ["teaW", "teaS"], ["teaS", "beds", "beds"], ["beds", "bedsM"], ["bedsM", "bedsN"],
    ["pass", "passW"], ["galE", "galSE"], ["galSE", "galS"], ["galS", "galSW"], ["galSW", "galW"], ["galS", "win"], ["win", "winW"], ["win", "winE"],
    ["galW", "court", "court"], ["court", "courtM"], ["courtM", "courtA"], ["courtA", "courtB"], ["courtB", "courtS"], ["courtS", "courtS2", "courtS"], ["courtS2", "winW"], ["courtS2", "winWW"], ["court", "bench0"], ["bench0", "bench1"],
    ["passW", "stew", "steward"], ["stew", "stewM"], ["stewM", "stewS"], ["stewS", "stewS2", "stewardS"], ["stewS2", "winE"], ["stewS2", "winEE"], ["passW", "waxD"], ["waxD", "wax", "wax"], ["waxD", "galE"], ["wax", "waxM"], ["waxM", "waxN"],
    ["vault", "vaultE"], ["vaultE", "vaultM"], ["vaultM", "vault2"], ["vault2", "grille"], ["grille", "old"], ["old", "oldS"], ["oldS", "oldW"],
  ];
  const N_ = -Math.PI, S_ = 0, E_ = -Math.PI / 2, W_ = Math.PI / 2; // facing +z, -z, +x, -x
  const SPOTS = {
    // the steps and the doors
    hStepA: ["foot", 3.95, 1.12, 217.72, S_, "sit"], hStepB: ["foot", 4.55, 1.12, 217.72, S_, "sit"], hDoorIn: ["inFoot", -3.75, 0.04, 228.3, S_, "stand"], hDoorOut: ["outFoot", 3.8, 0.04, 228.5, S_, "stand"],
    // the nave: four rows, the front ones with cushions and names on brass
    hPew1: ["aisle4", 2.1, G, 238.3, N_, "sit"], hPew2: ["aisle4", -2.4, G, 238.3, N_, "sit"], hPew3: ["aisle3", -2.1, G, 237.0, N_, "sit"], hPew4: ["aisle3", 3.0, G, 237.0, N_, "sit"], hPew5: ["aisle2", 2.2, G, 235.7, N_, "sit"], hPew6: ["aisle2", -3.4, G, 235.7, N_, "sit"],
    hPew7: ["aisle1", 3.2, G, 234.4, N_, "sit"], hPew8: ["aisle1", 2.55, G, 234.4, N_, "sit"], hPew10: ["aisle1", 1.9, G, 234.4, N_, "sit"], hPew9: ["aisle1", -2.4, G, 234.4, N_, "sit"],
    hDesk: ["roll", -3.05, G, 241.83, S_, "write"], hAsk: ["frontW", -3.05, G, 239.87, N_, "sit"], hRoll: ["roll", 0, G, 242.45, S_, "read"], hThrone: ["roll", 0.9, G + 0.3, 243.1, N_, "tend"], hNotice: ["naveNW", -6.0, G, 232.3, W_, "look"], hWall: ["rowE", 6.35, G, 236.3, E_, "touch"], hBack: ["naveNE", 5.6, G, 232.0, N_, "stand"],
    // the rolls
    hClerk1: ["laneS", -9.25, G, 238.1, E_, "write"], hClerk2: ["lane2", -9.25, G, 240.2, E_, "write"], hClerk3: ["laneN", -9.25, G, 242.3, E_, "write"], hStack: ["stackN", -11.9, G, 240.6, S_, "look"], hStack2: ["stackN", -12.4, G, 241.35, N_, "look"], hWheel: ["rolls", -9.0, G, 233.6, W_, "tend"], hGal: ["gal1", -14.35, M, 237.2, W_, "look"], hGal2: ["gal3", -9.4, M, 244.8, N_, "look"], hOver: ["lane2", -10.0, G, 240.9, E_, "stand"], hNails: ["rollsS", -7.75, G, 232.8, E_, "touch"],
    // the waiting room, the petitions
    hWait1: ["waitM", 9.9, G, 234.5, E_, "sit"], hWait2: ["waitM", 12.4, G, 234.3, W_, "sit"], hWait3: ["waitS", 9.6, G, 231.95, N_, "sit"], hWait4: ["waitSE", 12.7, G, 231.95, N_, "sit"], hWait5: ["waitM", 12.4, G, 236.8, W_, "sit"], hWait6: ["wait", 9.9, G, 236.9, E_, "sit"], hStove: ["waitSE", 13.85, G, 231.9, E_, "warm"], hDays: ["waitSE", 14.85, G, 232.7, E_, "touch"], hHatch: ["petM", 9.5, G, 240.02, S_, "call"], hAtHatch: ["hatch", 9.5, G, 238.2, N_, "stand"], hShovel: ["petM", 8.4, G, 241.2, N_, "tend"],
    // half way
    hTea1: ["teaM", 9.2, M, 241.2, E_, "sit"], hTea2: ["teaM", 9.2, M, 242.0, E_, "sit"], hTea3: ["teaM", 10.8, M, 242.0, W_, "sit"], hTea4: ["teaM", 10.8, M, 241.2, W_, "sit"], hKettle: ["teaW", 8.35, M, 242.75, W_, "tend"], hBoard: ["teaM", 9.4, M, 244.85, N_, "tend"],
    hBed1: ["bedsN", 8.3, M, 230.37, N_, "lie"], hBed2: ["bedsN", 10.6, M, 230.37, N_, "lie"], hBed4: ["bedsM", 15.13, M, 236.9, W_, "lie"],
    // upstairs
    hWin: ["win", 0.55, F1, 228.6, S_, "stand"], hWinW: ["winWW", -12.4, F1, 226.6, S_, "sit"], hWinE: ["winEE", 12.4, F1, 226.6, S_, "sit"], hDock: ["courtM", -11.58, F1 + 0.16, 239.95, N_, "sit"], hCourt1: ["courtA", -9.4, F1, 237.2, N_, "sit"], hJudge: ["bench1", -11.59, F1 + 0.36, 245.22, S_, "judge"],
    hLedger: ["stew", 12.0, F1, 236.1, N_, "write"], hBedA: ["stewS", 14.0, F1, 230.37, N_, "lie"], hWax: ["waxM", 10.4, F1, 242.4, E_, "tend"], hSticks: ["waxM", 9.6, F1, 242.6, W_, "tend"],
    // the vault
    hNight: ["vaultE", 10.5, V, 240.93, S_, "write"], hBedV: ["vaultM", 11.43, V, 238.0, W_, "lie"], hRack: ["vault2", 7.6, V, 239.5, S_, "tend"], hRack2: ["vault2", 3.8, V, 240.3, N_, "tend"], hOil: ["oldW", -7.75, V, 243.0, W_, "tend"],
  };
  // (an hour is about a minute, and the Hall is long: nobody is sent anywhere for less than two)
  const AWAY = [[0, "gone"]];
  const CAST = [
    { name: "keeper-hall", form: 0, outfit: "chiton", dye: "black", trim: "weld", kit: "dyed", day: [[0, "hBedA"], [6.1, "hWin"], [7.4, "hDesk"], [9, "hOver"], [10.4, "hDesk"], [11.8, "hThrone"], [12.8, "hDesk"], [14, "hTea1"], [16.2, "hDesk"], [17.4, "hRoll"], [20.5, "hLedger"], [23, "hBedA"]],
      turns: [["sealGoneDay", [[0, "hBedA"], [6.1, "hWin"], [8, "hTea1"], [10, "hDesk"], [11.8, "hThrone"], [12.8, "hDesk"], [14, "hTea1"], [16.4, "hDesk"], [17.4, "hRoll"], [20.5, "hWin"], [22.5, "hBedA"]]]] },
    // (Aumery: at the healer's of an afternoon, healer.js)
    { name: "keeper-hall-aumery", seed: 41607, form: 0, outfit: "chiton", dye: "black", trim: "weld", day: [[0, "hBed1"], [6.6, "hClerk1"], [10.6, "hTea2"], [12.8, "hClerk1"], [14, "goneS"], [18.8, "hClerk1"], [21.2, "hNails"], [21.8, "hTea2"], [22.6, "hBed1"]] },
    { name: "keeper-hall-ane", form: 1, outfit: "peasant", dye: "woad", trim: "linen", kit: "dyed", day: [[0, "hBed2"], [7, "hClerk2"], [10.6, "hGal"], [11.6, "hClerk2"], [12.4, "hWheel"], [14, "hTea3"], [16.6, "hSticks"], [17.6, "hPew6"], [20.4, "hTea3"], [21.6, "hBed2"]],
      turns: [["sealPressedDay", [[0, "goneS"]]], ["aneToldDay", AWAY], ["sealGoneDay", [[0, "hBed2"], [7.4, "hTea3"], [10, "hWheel"], [12, "hClerk2"], [15, "hTea3"], [17, "hStepA"], [20, "hPew6"], [21.6, "hBed2"]]]] },
    { name: "keeper-hall-usoa", form: 1, outfit: "peasant", dye: "murrey", trim: "weld", kit: "dyed", day: [[0, "gone"], [7.8, "hHatch"], [11.2, "hTea4"], [13.4, "hShovel"], [14.4, "hHatch"], [18.6, "gone"]] },
    { name: "keeper-hall-gorka", form: 0, outfit: "peasant", dye: "russet", trim: "green", day: [[0, "hWait3"], [6.4, "hDays"], [7, "hStove"], [7.7, "hWait1"], [12, "hAtHatch"], [12.4, "hWait1"], [20, "hStove"], [21, "hWait3"]],
      turns: [["petGorkaDay", [[0, "gone"], [9, "hAsk"], [11, "hPew3"], [14, "hWait1"], [18, "gone"]]], ["rollTwoDay", [[0, "hWait3"], [8, "hAtHatch"], [9.5, "hAsk"], [11, "gone"]]], ["hobbStruckDay", [[0, "hWait3"], [8, "hAtHatch"], [9.5, "hAsk"], [11, "gone"]]]] },
    { name: "keeper-hall-hobb", form: 0, outfit: "nomad", dye: "black", trim: "linen", day: [[1.8, "hRack2"], [2.8, "hNight"], [5.6, "hOil"], [6.4, "hBedV"], [16.4, "hNight"], [17.3, "hBack"], [20.6, "hRack"], [21.2, "hNight"]],
      turns: [["hobbStruckDay", [[0, "gone"], [9, "hStepB"], [12, "hTea2"], [13.4, "hStepB"], [16.8, "hPew10"], [20.6, "gone"]]], ["rollTwoDay", [[1.8, "hRack2"], [2.8, "hNight"], [5.6, "hOil"], [6.4, "hBedV"], [16, "hPew10"], [20.8, "hNight"]]]] },
    { name: "keeper-hall-itziar", form: 1, outfit: "peasant", dye: "green", trim: "linen", kit: "dyed", day: [[0, "gone"], [17, "hPew8"], [20.7, "gone"]],
      turns: [["hobbStruckDay", [[0, "gone"], [9, "hStepA"], [12, "gone"], [16.8, "hPew8"], [20.6, "gone"]]], ["rollTwoDay", [[0, "gone"], [15.8, "hPew8"], [20.9, "gone"]]]] },
    { name: "keeper-hall-lady", form: 1, outfit: "chiton", dye: "murrey", trim: "black", kit: "dyed", day: [[0, "goneE"], [9.4, "hPew1"], [12.2, "goneE"], [16.8, "hPew1"], [20.6, "goneE"]], turns: [["pageCorvinDay", [[0, "goneE"]]]] },
    { name: "keeper-hall-beltran", form: 0, outfit: "peasant", dye: "weld", trim: "russet", day: [[0, "goneE"], [8.2, "hDock"], [12.2, "hCourt1"], [13, "hDock"], [17.2, "hPew9"], [20.5, "goneE"]],
      turns: [["gooseFreeDay", [[0, "goneE"], [8.2, "hCourt1"], [12, "hWait4"], [17.2, "hPew9"], [20.5, "goneE"]]], ["gooseGuiltyDay", [[0, "goneE"], [8, "hWinE"], [16, "hCourt1"], [17.2, "hPew3"], [20.5, "goneE"]]]] },
    { name: "keeper-hall-katalin", form: 1, outfit: "peasant", dye: "madder", trim: "linen", day: [[0, "hBed4"], [5.4, "hKettle"], [8.8, "hBoard"], [11, "hKettle"], [13.8, "hStove"], [15, "hBoard"], [17, "hPew7"], [20.4, "hKettle"], [22.4, "hBed4"]] },
    { name: "keeper-hall-xabat", form: 0, outfit: "peasant", dye: "madder", trim: "black", kit: "dyed", day: [[0, "goneE"], [7.4, "hWax"], [10, "hSticks"], [12, "hWax"], [14.2, "hTea4"], [16.4, "hWax"], [18.4, "goneE"]] },
    { name: "keeper-hall-warden", form: 0, outfit: "peasant", dye: "madder", trim: "black", kit: "light", day: [[0, "goneE"], [6.6, "hDoorIn"], [21, "goneE"]] },
    // those who come and go: waiters, two to read the wall, a clerk nobody has been introduced to
    { name: "keeper-hall-waiter", form: 1, outfit: "druid", dye: "woad", trim: "linen", day: [[0, "goneE"], [8.4, "hWait3"], [14, "hWait6"], [17.8, "goneE"]] },
    { name: "keeper-hall-new", form: 0, outfit: "peasant", dye: "green", trim: "black", day: [[0, "gone"], [9.2, "hNotice"], [10, "hWait2"], [15.4, "hAtHatch"], [16, "gone"]] },
    { name: "keeper-hall-clerk", form: 0, outfit: "chiton", dye: "linen", trim: "black", day: [[0, "goneE"], [7.6, "hClerk3"], [10.6, "hStack"], [12.2, "hClerk3"], [16, "hGal2"], [17.4, "hPew2"], [20.6, "goneE"]] },
    { name: "keeper-hall-reader", form: 1, outfit: "nomad", dye: "linen", trim: "madder", day: [[0, "gone"], [10.4, "hWall"], [12.4, "hPew5"], [13.4, "gone"], [17, "hPew5"], [20.6, "gone"]] },
    { day: [[0, "goneE"], [8, "hWait5"], [16.6, "goneE"]], outfit: "nomad", dye: "black" },
    { day: [[0, "goneS"], [11, "hNotice"], [12, "hWinW"], [14.6, "goneS"]], outfit: "druid", dye: "russet" },
    { day: [[0, "gone"], [9, "hRack"], [11.6, "gone"], [13.6, "hRack"], [15.8, "gone"]], outfit: "peasant", dye: "russet" },
  ];
  // a pen going, a page held to the light, a number called, fingers along a wall
  const POSES = {
    write: (set, arm, t, i, chair) => { const lift = chair(); arm("right", 44 + 3 * Math.sin(t * 5 + i), 4 + 5 * Math.sin(t * 0.8 + i), 58); arm("left", 40, 10, 66); set("torso", 1, 12); return lift; },
    judge: (set, arm, t, i, chair) => { const lift = chair(); arm("right", 34, 10, 84); arm("left", 34, 10, 84); return lift; },
    read: (set, arm, t, i) => { arm("right", 42 + 4 * Math.sin(t * 0.5 + i), 4 + 6 * Math.sin(t * 0.25), 62); arm("left", 34, 12, 74); set("torso", 1, 8); },
    call: (set, arm, t, i, chair) => { const lift = chair(), up = Math.max(0, Math.sin(t * 0.22 + i) - 0.8) / 0.2; arm("right", 34 + 60 * up, 6, 70 - 36 * up); arm("left", 36, 10, 70); return lift; },
    tend: (set, arm, t, i) => { arm("right", 48 + 8 * Math.sin(t * 1.3 + i), 6 + 5 * Math.sin(t * 0.7 + i), 40); arm("left", 44 + 6 * Math.sin(t * 1.1 + i * 2), 8, 46); set("torso", 1, 12); },
    look: (set, arm) => { arm("right", 34, 6, 96); arm("left", 26, -4, 88); },
    touch: (set, arm, t, i) => { arm("right", 88 + 6 * Math.sin(t * 0.4 + i), 4 + 8 * Math.sin(t * 0.3), 24); arm("left", 4, 5, 10); },
    warm: (set, arm) => { for (const side of ["left", "right"]) arm(side, 52, 6, 30); },
  };
  // Whether feet `p` (m) are in the Hall, its loggia with it
  const inside = (p) => p[1] > -5 && p[1] < 15 && Math.abs(p[0]) < 15.6 && p[2] > 225 && p[2] < 246.2;
  if (window.House) window.House.add({ id: "hall", needs: "hall-roll", doors: "door-hall-", inside, nodes: N, ways: WAYS, spots: SPOTS, cast: CAST, poses: POSES, says: { hRoll: { "keeper-hall": "keeper-hall-reading" } } });

  const BYE = window.Talk.BYE, CLOSE = { say: "Leave it.", end: true }, ELSE = { say: "Something else.", to: "hi" };
  const SEALED = ["sealPressed", "sealGone", "aneTold"], ROLLED = ["rollTwo", "hobbStruck"], TRIED = ["gooseFree", "gooseGuilty"], ASKED = ["petGorka", "petKing", "petWho"];
  const remark = window.Talk.REMARKS["keeper-hall"];
  // something to look at with one thing to say about it, or more
  const look = (name, say, more = {}) => ({ name, start: "hi", nodes: { hi: { say, choices: [CLOSE], ...more.hi }, ...more.nodes } });
  window.Talk.add({
    "keeper-hall": {
      name: "Steward Aldric, of the Hall",
      start: "hi",
      nodes: {
        hi: { say: "The Hall keeps what you leave with it, under seal, in the vaults below. That is all the Hall does now. It used to do a great deal more.", when: [
          ["sealPressedDay", "Good day. We have had a departure. The first in eleven months. One supposes the Court is pleased. There is a cake upstairs, if you would like some. Nobody has cut it."],
          ["sealGoneDay", "Good day. The seal has been mislaid. I have written up to the Court for another. I expect an answer in the usual time."],
          ["aneToldDay", "Good day. My junior clerk has not come in. I have put her down as late. I intend to put her down as late for some years."],
          ["hobbStruckDay", "Good day. I ruled a line through a name last night, and when I came to the gap I didn't know what to do with my mouth. The bench did it for me. Somebody laughed."],
          ["pageCorvinDay", "Good day. The bench is one family shorter this morning. There was a paper on my door. The Hall has no opinion of it. I have read it four times."],
          ["sevenNamedDay", "Good day. A lady came in, wrote her name in the roll and asked for nothing whatever. The roll had her down as gone up. I have had to rule a line through it. My hand shook."],
        ], choices: [
          { say: "The warrant on your desk isn't sealed.", to: "warrant", if: "warrantSeen", unless: SEALED },
          { say: "Your seals have somebody's thumb in them.", to: "thumb", if: ["sealTrue", "sealScar"], unless: ["thumbSaid", "sealGone"] },
          { say: "One of the names on the roll is asleep in your vault.", to: "eneko", if: "hobbKnown", unless: ROLLED },
          { say: "What did it used to do?", to: "used" },
          { say: "Tell me about the Court.", to: "court" },
          { say: "What's this building?", to: "house" },
          { say: "I'd like to leave something here.", to: "deposit" },
          BYE ] },
        used: { say: "Taxes. Judgements. Weddings, for families of standing. All of it in the King's name, and his seal came down the stair every spring. Then it came every second spring. Then it stopped.", choices: [
          { say: "When did it stop?", to: "stop" },
          ELSE, BYE ] },
        stop: { say: "Before my time. Before my master's. The ledgers say the last seal was pressed in good red wax and the date was left blank. I've looked at it more often than I should.", choices: [
          { say: "Could I see it?", to: "see" }, ELSE, BYE ] },
        see: { say: "It's a public record. The case is upstairs in the window room, on the left as you face the square. The ones on the right are more recent. People don't generally look at both.", choices: [ ELSE, BYE ] },
        court: { say: "The King's household lived in the Tower, above the first deck, in the towers within the Tower. Courtiers, guards, cooks, the lot. They went up and didn't come down, a few at a time, over a long time.", choices: [
          { say: "And the King?", to: "king" },
          { say: "Whose chair is that, under the sheet?", to: "chair" },
          ELSE, BYE ] },
        king: { say: "Long may he reign. That is what we say. I find I can't say it any other way.", choices: [ ELSE, BYE ] },
        chair: { say: "His, should he come down. I dust it at noon. I dust the sheet, that is. My master dusted the chair, and wore the gilt off one arm, and never forgave himself.", choices: [ ELSE, BYE ] },
        house: { say: "It's Dekand on the stone over the door. It's the Big House in the street. The clerks call the cellar the Moshkal, which isn't a word at all, and they've called it that for as long as there have been clerks. I have a map of the rooms somewhere. It has one more on it than I've found.", choices: [ ELSE, BYE ] },
        deposit: { say: "By all means. You'll need the form. The form needs the King's seal. ... Yes. I know. But it's an excellent vault, and nobody has had anything stolen from it since we stopped being able to put anything in.", choices: [ ELSE, BYE ] },
        warrant: { say: "It wants a seal. It has wanted one for eleven months. I melt the wax, and then it's supper. I'm not refusing. I would never refuse. I'm only slow.", choices: [
          { say: "Whose name is on it?", to: "whose" },
          { say: "What happens when it's sealed?", to: "happens" },
          BYE ] },
        happens: { say: "The bell is told, and the bell tells the quarter. Somebody puts on their good clothes. There's a chair by a window, very high up, and a lamp in it. The family has a letter from me. I used to write them all fresh. I'm ashamed to say there's a form now.", choices: [
          { say: "Whose name is on this one?", to: "whose" }, BYE ] },
        whose: { say: "My junior clerk's. Ane. She'll be sixteen any day now. It came round in the pile, and she wrote it out herself, because that's her work. A very fair copy. When she got to the name she asked me if it was a common one.", set: "aneNamed", choices: [
          { say: "What did you tell her?", to: "common" },
          { say: "It's the law. Seal it.", to: "press", set: "sealPressed" },
          { say: "Who'd stop you tearing it up?", to: "tear" },
          { say: "I'll think about it.", end: true } ] },
        common: { say: "I said there were a great many Anes.", choices: [
          { say: "It's the law. Seal it.", to: "press", set: "sealPressed" },
          { say: "She ought to be told.", to: "told" },
          { say: "Who'd stop you tearing it up?", to: "tear" },
          BYE ] },
        told: { say: "She ought. She sits at the second desk, in the rolls, through there. I walk past it eleven times a day. I've counted. Perhaps it would come better from somebody who's only passing.", choices: [ BYE ] },
        tear: { say: "Nobody. That's what frightens me. While I have a seal I have to use it, and while I have a warrant I have to seal it. If I began deciding, you see, I'd have to have been deciding all along.", choices: [
          { say: "And if there wasn't a seal?", to: "noseal" },
          { say: "It's the law. Seal it.", to: "press", set: "sealPressed" },
          BYE ] },
        noseal: { say: "Then I couldn't. ... It's kept in the wax room, upstairs. In a flat box on the table. It isn't locked. I've been meaning to say something to somebody about that. There's a great deal of hot wax in there, and it's only boxwood.", set: "sealHint", choices: [ BYE ] },
        press: { say: "Yes. ... Would you hold the candle? Thank you. It goes a good deal easier with two. There. That's a very clean one. I'll take it up to the bell in the morning.", choices: [ BYE ] },
        thumb: { say: "... Shut the ledger, would you. Yes. My master's master had it cut, by the wax-maker's grandmother, the spring the last one didn't come. She nicked it. He said it would only be until the next. There were people waiting, you see. It would have been unkind to keep them.", set: "thumbSaid", choices: [
          { say: "So nobody up there has sent for anyone.", to: "nobody" },
          { say: "Three stewards, all lying.", to: "lying" } ] },
        nobody: { say: "Not in my time. Nor my master's. I send them up. I send a letter with them, every one, asking if they were wanted. I leave a space for the reply.", choices: [ { say: "Farewell.", end: true } ] },
        lying: { say: "Anticipating. That was the word I was given, with the keys. I turned it over for a year or two, and then one morning I found I'd stopped.", choices: [ { say: "Farewell.", end: true } ] },
        eneko: { say: "I know. ... I read that roll every night, and there's a man at the back by the post who moves his lips. I have known for nineteen years. I say 'present' for him with particular care.", choices: [
          { say: "Then strike him off. Let him go home.", to: "strike" },
          { say: "His child sits four yards from him.", to: "child" },
          { say: "I'll say nothing.", end: true } ] },
        strike: { say: "He'd have to have never gone. There'd have to be a line through him, and my initials. And somebody of standing to witness it, and there's only Madam Vessaly left on that bench who can sign her own name. She's never been asked for anything but money. She might be rather pleased.", set: "strikeHint", choices: [ BYE ] },
        child: { say: "Itziar. Every evening, since she was so high. I thought it was for the name. Then I noticed where she looks when I say it. She doesn't look at me.", set: "itziarKnows", choices: [
          { say: "Then strike him off. Let him go home.", to: "strike" },
          BYE ] },
      },
    },
    "keeper-hall-reading": {
      name: "Steward Aldric, reading the roll",
      start: "hi",
      nodes: {
        hi: { say: "... Tilda, of Rope Lane. Present. Oswin, his brother. Present. Little Mab. Present. Markel, the lamp-man. ... Present.", when: [
          ["hobbStruckDay", "... Oswin, his brother. Present. Little Mab. Present. ... And then there's a line. I beg your pardon. I always take a breath there. Hanne, of the Stairs. Present."],
        ], set: "rollHeard", choices: [
          { say: "Who are you answering for?", to: "who" },
          { say: "Listen for a while.", to: "listen", calm: 0.2 },
          { say: "Leave him to it.", end: true } ] },
        who: { say: "All of them. Everyone who has gone up. It has to be called every night, and it has to be answered, and they can't. It takes till dark. Would you mind sitting? I lose my place.", choices: [ BYE ] },
        listen: { say: "The names go on. He doesn't hurry any of them. After a time you notice that the people on the benches each go still at a different moment, and after that they begin to put their coats on.", choices: [ { say: "Leave him to it.", end: true } ] },
      },
    },
    "keeper-hall-aumery": {
      name: "Aumery, of the rolls",
      start: "hi",
      nodes: {
        hi: { say: "Quietly, please. They're only paper, but they've been asleep a long time. Births to the left, goings up to the right. There's a good deal more on the right.", when: [
          ["sealPressedDay", "Please don't sit at that desk. She'll have left it tidy. I'd sooner not know how tidy."],
          ["aneToldDay", "The second desk's free, if you want to write a letter. She left the flower. She's written on the blotter, 'gone to see about a goose'. We haven't got a goose."],
        ], choices: [
          { say: "Why three desks?", to: "desks" },
          { say: "Is there a book about this place?", to: "moshkal" },
          { say: "Whose are the threads on the wall?", to: "threads" },
          { say: "Do people ever come back off the roll?", to: "back", if: "rollHeard" },
          BYE ] },
        desks: { say: "One's mine. One's Ane's. The third is for whoever comes next. We put the difficult ones on it. It's been a very good arrangement, except for whoever comes next.", choices: [ ELSE, BYE ] },
        moshkal: { say: "About it? It is one. There was a house of books here before there was a town, and somebody built the Hall on it to keep the rain off. The clerks have a word for the bottom floor, the Moshkal. It was longer once. And we're cuilos, that's an old word too. It meant somebody who paints and somebody who writes. They hadn't noticed there was a difference.", set: "moshkalSaid", choices: [
          { say: "Can I see it?", to: "seeit" }, ELSE, BYE ] },
        seeit: { say: "Down the stair, through the strongroom, through the grille. It's rusted open, it's quite all right. Don't touch the door at the end. It isn't forbidden. It's only that nobody's ever wanted to twice.", choices: [ ELSE, BYE ] },
        threads: { say: "A nail for each street. A red thread when somebody goes up, and when the thread's rotted through we say the street's over it. I used to tie them. The Sister across the water knots hers, one for every year. I've never told her about ours. I think she'd be angry about the nails.", choices: [ ELSE, BYE ] },
        back: { say: "The roll says no. ... It's a very well-kept roll. If I ever heard different I'd have to write it down, and so I'm a little deaf, in the evenings.", choices: [ ELSE, BYE ] },
      },
    },
    "keeper-hall-ane": {
      name: "Ane, the junior clerk",
      start: "hi",
      nodes: {
        hi: { say: "If it's births you want him, if it's goings up you want him, and if it's something you've spilled you want me. I'm nearly sixteen. There's going to be a cake. I'm not supposed to know.", when: [
          ["sealGoneDay", "Sixteen! Look, it's all gone, he had two pieces. He put his pen down. In the daytime! He said he'd nothing to seal and he might as well."],
        ], choices: [
          { say: "Your name's on the steward's desk.", to: "tell", if: "aneNamed", unless: SEALED },
          { say: "What do you do here?", to: "work" },
          { say: "What's that wheel?", to: "wheel" },
          { say: "Do you like the steward?", to: "aldric" },
          BYE ] },
        work: { say: "Copying. The old ones go brown, and before they go altogether you write them out new. I'm on the B's. I've done four hundred Bens. You start to feel for them. There's one who was fined for shouting, eleven times, and then it stops, and I thought, oh, Ben.", choices: [ ELSE, BYE ] },
        wheel: { say: "It's for reading eight books at once. You pedal. He says it's for scholarship. If you put the cat on the top one and go slowly it stays on all the way round. That's what I've found out by scholarship.", choices: [ ELSE, BYE ] },
        aldric: { say: "He walks past my desk ever such a lot. He stops, like he's going to say something, and then he straightens the inkwell. It's very straight now.", set: "aneNamed", choices: [ ELSE, BYE ] },
        tell: { say: "On the ... oh. Is that why he asked me did I like heights? I wrote it. I thought, that's funny, she's got my street as well. I thought, poor thing.", choices: [
          { say: "He hasn't sealed it. He won't, if he can help it.", to: "wont" },
          { say: "There are people in the Rag Warren who said no.", to: "warren" },
          { say: "It's a great honour.", to: "honour" } ] },
        wont: { say: "No. He'd just walk past it for ever, wouldn't he. And straighten things. And one day somebody'd ask him, properly, with a form, and he'd do it, because it was a form.", choices: [
          { say: "There are people in the Rag Warren who said no.", to: "warren" },
          { say: "Then wait, and see.", to: "wait" } ] },
        warren: { say: "What, just no? You can do that? ... It isn't in the book. I've copied the whole book. There's a place on the form for the name and a place for the seal, and there isn't anywhere to put no. ... Don't tell him where. Tell him I've gone about the goose. He'll have to look it up.", set: "aneTold", choices: [
          { say: "Good luck, Ane.", end: true } ] },
        honour: { say: "That's what it says. I always put a bit of a curl on the H.", choices: [
          { say: "There are people in the Rag Warren who said no.", to: "warren" },
          BYE ] },
        wait: { say: "I'll finish the Bens, anyway. Somebody should.", choices: [ BYE ] },
      },
    },
    "keeper-hall-usoa": {
      name: "Usoa, at the hatch",
      start: "hi",
      nodes: {
        hi: { say: "Have you a number? No. Then I can't see you. I can hear you, but I can't see you. What is it?", when: [
          ["petGorkaDay", "It came back. They don't come back. 'Granted. The gentleman is to be seen at nine.' It's not even a form, it's somebody's hand. I went out and I said, Gorka, and he looked behind him."],
          ["petKingDay", "You had an answer. It was in my tray, folded in three. 'He has been told. He asks what you think he should do.' I've put it back in the tray. I don't care for it."],
          ["petWhoDay", "You've had an answer. All it says is, 'So would I, some nights.' And then there's a drawing of a hatch, with me in it. It's quite like. I've kept it."],
          ["rollTwoDay", "Sixty-one thousand, two hundred and twenty! ... I said it out loud. Nineteen years I've been sat behind that nineteen. The tile's rusted on, I've had to chalk it."],
          ["hobbStruckDay", "Sixty-one thousand, two hundred and twenty! ... I said it out loud. Nineteen years I've been sat behind that nineteen. The tile's rusted on, I've had to chalk it."],
        ], choices: [
          { say: "I've a number. Sixty-one thousand, two hundred and twenty-six.", to: "number", if: "hallTicket" },
          { say: "I want to put in a petition.", to: "petition", unless: ASKED },
          { say: "Who reads them?", to: "reads" },
          { say: "Why has the queue stopped?", to: "queue", unless: ROLLED },
          BYE ] },
        number: { say: "Oh, that's a good one. That's only seven off. The lady with the knitting is ahead of you, and Gorka's ahead of her, and he's next. He's been next for nineteen years.", choices: [ { say: "Why has it stopped?", to: "queue", unless: ROLLED }, ELSE, BYE ] },
        queue: { say: "Because of nineteen. Sixty-one thousand, two hundred and nineteen. He went in, and he asked his question, and the rule is I call the next when the last one comes out. And he never came out. He went up. A lamp-man, he was, with a little girl by the hand. I had to walk her home.", set: "queueKnown", choices: [
          { say: "What was his name?", to: "lampman" }, ELSE, BYE ] },
        lampman: { say: "Markel. They read him every night, about a third of the way through. Then I go home.", set: "markelName", choices: [ BYE ] },
        reads: { say: "They go down the chute. And now and then, of a morning, there's one in my tray with an answer on the back. In a lovely hand. It's not the steward's, he does his sevens with a bar. I used to ask about it. Nine, there've been. I keep them in the pigeonholes.", set: "handKnown", choices: [ ELSE, BYE ] },
        petition: { say: "You don't need a number to put one in. You only need a number to be told about it. Say what it is, I'll write it, my writing's better than yours. I'm sorry, but it is, I've seen people's writing.", choices: [
          { say: "That Gorka be seen.", to: "posted", set: "petGorka" },
          { say: "That the King be told how things are.", to: "posted", set: "petKing" },
          { say: "I'd like to know who answers these.", to: "posted", set: "petWho" },
          { say: "Never mind.", to: "hi" } ] },
        posted: { say: "... 'be seen.' Full stop. There. It'll go down tonight with the others. Look for it in the morning. I mean, don't. But I do.", when: [
          ["petKing", "... 'how things are.' I'll not put how things are. He'd want to know how much of it. There. It'll go down tonight with the others."],
          ["petWho", "... 'who answers.' Well! I hope you're not in trouble. I hope I'm not. It'll go down tonight with the others."],
        ], choices: [ BYE ] },
      },
    },
    "keeper-hall-gorka": {
      name: "Gorka, who is next",
      start: "hi",
      nodes: {
        hi: { say: "Sit anywhere but there, that's the lady with the knitting's. Sixty-one thousand, two hundred and twenty. That's me. I'm next.", when: [
          ["petGorkaDay", "I've been seen. Five minutes, it took. He'd got the file out. He said it was perfectly in order and he couldn't think why nobody'd told us. I came back in here and sat down. I don't know where else to sit."],
          ["rollTwoDay", "She called it. My number. I stood up and my knees went, and the whole room clapped. I'm having a minute."],
          ["hobbStruckDay", "She called it. My number. I stood up and my knees went, and the whole room clapped. I'm having a minute."],
        ], choices: [
          { say: "How long have you been waiting?", to: "long" },
          { say: "What are you here to ask?", to: "ask" },
          { say: "How do you read that board?", to: "board" },
          BYE ] },
        long: { say: "Me? Eleven years. My mother before that. It was my grandfather's ticket. He only came in out of the rain. You don't give up a place, though, do you. There's people behind you.", choices: [ { say: "What did he want to ask?", to: "ask" }, ELSE, BYE ] },
        ask: { say: "Whether he could put a second window in the kitchen. It's a dark kitchen. ... We could've just done it. My mother said that every single morning, and then she'd get her coat.", choices: [ ELSE, BYE ] },
        board: { say: "From the left. It goes up in twenties. That first one's eight-thousands, there's seven of those. Then thirteen four-hundreds. The shell's nothing, no twenties at all. And nineteen. A bar's five and a dot's one. I worked it out in my second year. I was so pleased. Then I saw it hadn't moved.", set: "boardRead", choices: [ ELSE, BYE ] },
      },
    },
    "keeper-hall-hobb": {
      name: "Hobb, the night man",
      names: [["hobbStruckDay", "Markel, the lamp-man"], ["hobbKnown", "Hobb, who is Markel"]],
      start: "hi",
      nodes: {
        hi: { say: "Vault's shut. Well, it's open. But if anyone asks, it's shut, and you're a mouse. There's tea in the pot if you're a mouse.", when: [
          ["hobbStruckDay", "Morning! Did you ever see such a thing? Look at it. The sun's on all of it. I'd forgotten it came down as far as the steps."],
          ["rollTwoDay", "She brought a cushion. She said, budge up. That's all she said. Nineteen years, and it was 'budge up'."],
          ["hobbKnown", "It's you. Mind the third box, it sings. Have you said anything? No. No, you'd not have. Sit down."],
        ], choices: [
          { say: "Your writing. It's on the backs of the petitions.", to: "hand", if: "handKnown", unless: "hobbHand" },
          { say: "You move your lips when they read the roll.", to: "lips", if: "rollHeard", unless: "hobbKnown" },
          { say: "Were you a lamp-man, once?", to: "lips", if: "markelName", unless: "hobbKnown" },
          { say: "She knows you're here. Itziar.", to: "knows", if: ["hobbKnown", "itziarKnows"], unless: ROLLED },
          { say: "Why did you go up?", to: "why", if: "hobbKnown" },
          { say: "Do you want your name struck off?", to: "off", if: "strikeHint", unless: ROLLED },
          { say: "What's in the boxes?", to: "boxes" },
          { say: "What's behind the grille?", to: "grille" },
          BYE ] },
        boxes: { say: "Everything anyone ever left. A harp. A crown made of antlers. Somebody's front door, that's jade, there, look, and the house went and the door stayed. I dust it. I knock, sometimes. It's only manners.", choices: [ ELSE, BYE ] },
        grille: { say: "The old library. I put a drop of oil in the saucers, so it isn't dark for it. Nobody told me to. The door at the end's a face, and it's got its mouth shut, and I've always felt it was being polite about something.", choices: [ ELSE, BYE ] },
        hand: { say: "Somebody has to. They come down that chute like snow. Most of them only want telling they've been heard. I do one a night. I do the oldest first, so generally they're dead, but it's nice for them. You'll not tell Usoa? She thinks it's somebody important.", set: "hobbHand", choices: [ ELSE, BYE ] },
        lips: { say: "... Put that lamp down a bit. Markel. That's right. I used to light the square. I'd a wife, that died, and I came up here with a ticket to ask could she have a stone, and they said no, but they'd a place for me upstairs. So up I went. And on the ninth day I got up out of the chair and came down again.", set: "hobbKnown", choices: [
          { say: "Why?", to: "why" },
          { say: "Why not go home?", to: "home" } ] },
        why: { say: "They light the lamps up there as well. Every one, every night. And there was a fellow doing it badly. I sat and watched him do it badly for eight nights. And on the ninth I thought, I've left the child with that woman from the hatch.", choices: [ { say: "Why not go home?", to: "home", unless: ROLLED }, ELSE, BYE ] },
        home: { say: "Because I'm on the roll. If I'm down here then I'm not up there, and if I'm not up there then there's a lamp out, and they'd send for the next of the name. That's how it goes, it goes by names. And she's got my name. So I'm present. I say it every night. I'm the only one that is.", set: "hobbWhy", choices: [
          { say: "She sits in the back row every evening.", to: "row" }, BYE ] },
        row: { say: "I know. She's grown. She does her hair like her mother. I stand by the post. It's a good post.", choices: [
          { say: "She knows you're here.", to: "knows", if: "itziarKnows", unless: ROLLED }, BYE ] },
        knows: { say: "She never. ... How long? ... She'd have been seven. She'd have, all that time, sat there. And I was stood behind her thinking, don't cough.", choices: [
          { say: "Sit next to her tomorrow.", to: "sit", set: "rollTwo" },
          { say: "Better she doesn't have to pretend.", to: "pretend" } ] },
        sit: { say: "What would I say? ... No. No, I'd not have to, would I. You don't talk during the roll.", choices: [ BYE ] },
        pretend: { say: "No. ... No, you'll be right. It's a good post.", choices: [ BYE ] },
        off: { say: "Off? So I'd never gone? I'd have to be Markel in the daytime. I've not got the clothes. ... You'd have to ask that lady on the front bench. I couldn't ask her. I used to do her porch.", choices: [ BYE ] },
      },
    },
    "keeper-hall-itziar": {
      name: "Itziar, in the back row",
      start: "hi",
      nodes: {
        hi: { say: "You can sit. It's not anybody's, the back row. I just come for the names.", when: [
          ["hobbStruckDay", "He's looked at that wall for an hour. I said, Dad, it's a wall. He said, yes, but it's in the sun."],
          ["rollTwoDay", "He smells of lamp oil and mice. I'd forgotten the lamp oil. Shh. It's nearly him."],
        ], choices: [
          { say: "Is there one you come for?", to: "one" },
          { say: "There's a man by the post, behind us.", to: "post", if: "hobbKnown", unless: ROLLED },
          BYE ] },
        one: { say: "My father. He's about a third of the way through. Markel, the lamp-man. Then I stay for the rest, because it looks rude if you go after yours. You get to know the others. I'm very fond of Little Mab.", set: ["rollHeard", "markelName"], choices: [
          { say: "I'm sorry.", to: "sorry" }, BYE ] },
        sorry: { say: "Don't be. He's very well looked after. I get the feeling.", choices: [ BYE ] },
        post: { say: "Don't turn round. ... I know there is. I was seven. I'd dropped my mitten, and I went back for it, and he was standing there with it, crying, and he gave it me and said, 'mind how you go, miss.' Miss! So I thought, all right. It's a game. I'll be good at it.", set: "itziarKnows", choices: [
          { say: "You could stop playing.", to: "stop" },
          { say: "I won't say a word.", end: true } ] },
        stop: { say: "He'd have to stop first. He's the one that's hiding. You can't find somebody till they want finding, it spoils it.", choices: [ BYE ] },
      },
    },
    "keeper-hall-lady": {
      name: "Madam Vessaly, on the front bench",
      start: "hi",
      nodes: {
        hi: { say: "This is the Vessaly bench. You may stand near it.", when: [
          ["hobbStruckDay", "I have signed something. My own name, in ink, and it did something. I have been signing for forty years, and it has always been for hats."],
          ["sevenNamedDay", "You will have heard that my cousin is at the inn. Eating. In a window. I sent her gloves. I did not send a note. I should have sent a note."],
        ], choices: [
          { say: "I need someone of standing to witness a line in the roll.", to: "witness", if: "strikeHint", unless: ROLLED },
          { say: "Why do you come every day?", to: "come" },
          { say: "Whose are the names on the brass?", to: "brass" },
          BYE ] },
        come: { say: "To be seen to. My grandmother sat here when there were judgements, and my mother sat here when there were weddings. I sit here when there is a man reading a list. One keeps the seat warm. It is a cold bench.", choices: [ BYE ] },
        brass: { say: "Families who gave. A bench for a son, a cushion for a nephew. One was thanked, you see. The row behind gave nobody, and they have no cushions, and I have noticed that they arrive in larger numbers.", choices: [ BYE ] },
        witness: { say: "Strike a name out? On whose word? The man is the lamp-man. He did our porch. He used to lift his hat to my cat. ... He has been in the cellar all this time? In the damp? Give me the pen. What do they do, if one has made a mistake? What could they possibly do to one? I have only the bench.", choices: [
          { say: "Sign here, madam.", to: "signed", set: "hobbStruck" },
          { say: "Think it over.", end: true } ] },
        signed: { say: "There. It has blotted. No, leave it, I like it. Tell the steward to rule his line. And tell that man my porch has been a disgrace for nineteen years.", choices: [ BYE ] },
      },
    },
    "keeper-hall-beltran": {
      name: "Beltran, the accused",
      start: "hi",
      nodes: {
        hi: { say: "You'll not be the judge? No. I always ask. Forty-one years, I've got up every time that door goes.", when: [
          ["gooseGuiltyDay", "Guilty! Did you hear? In front of everyone. Well, in front of you. Guilty as anything. I slept nine hours. I've been telling people on the stairs."],
          ["gooseFreeDay", "Not guilty. That's what it was, all along. Nobody did anything. I keep coming up to tell somebody, and there's nobody up here. I might take up a hobby."],
        ], choices: [
          { say: "What did you do?", to: "did", unless: TRIED },
          { say: "Why do you keep coming?", to: "keep", unless: TRIED },
          { say: "Who could hear the case?", to: "hear", unless: TRIED },
          { say: "And the goose?", to: "goose", if: TRIED[1] + "Day" },
          BYE ] },
        did: { say: "I'm accused of a goose. The property of Widow Sancha, of the Dyers' Cut. The judge heard it all, and he said it was a fine point, and he'd adjourn till the King's pleasure was known. And he put his papers straight, and went up, and that's him gone.", set: "caseKnown", choices: [
          { say: "Did you take it?", to: "take" }, ELSE, BYE ] },
        take: { say: "I'll only say that to the bench.", choices: [ ELSE, BYE ] },
        keep: { say: "I'm on my honour. Eight till six, with an hour for dinner. I was let go home for my wedding. I've a stool now, it was standing for the first ten years. That cushion's from the clerks.", set: "caseKnown", choices: [ ELSE, BYE ] },
        hear: { say: "Anyone sat in the middle, I'd think. It's the chair that's the judge, that's what he used to say. There's only a cloth on it. The way round's on the right, there's a step.", set: "caseKnown", choices: [ BYE ] },
        goose: { say: "'One goose, or the value of a goose.' I'm to take it round to her granddaughter on market day. I've ironed a shirt.", choices: [ BYE ] },
      },
    },
    "keeper-hall-katalin": {
      name: "Katalin, who makes the tea",
      start: "hi",
      nodes: {
        hi: { say: "Wipe your feet. There's clerks live here. Cup? It's the tea that runs this place. The King's only signed for it.", when: [
          ["sealPressedDay", "There's a cake there. Sixteen candles. Help yourself. I can't seem to pick the knife up."],
          ["sealGoneDay", "You've missed the cake. The steward had two slices and then he sang. We didn't know he had it in him. I'm not certain he did."],
          ["aneToldDay", "I wrapped the cake up and sent it to an address. Never you mind what address. It's gone to be eaten, that's all."],
        ], choices: [
          { say: "A cup, please.", to: "cup", give: "tea", calm: 0.2 },
          { say: "Whose bed is the bare one?", to: "bare" },
          { say: "Who's the cake for?", to: "cake", unless: SEALED },
          { say: "Who takes the night man his supper?", to: "night" },
          BYE ] },
        cup: { say: "Careful, it's been stewing since the roll. There's some'll tell you it's too strong. They're up in the Tower and I'm down here.", choices: [ BYE ] },
        bare: { say: "Clerk before Ane. Nice lad, sang in the bath. He'd a warrant, all in order. I stripped it the same day, you have to, or you don't. I've washed that blanket every month since. It's not been slept in. It's only that it's his turn.", choices: [ BYE ] },
        cake: { say: "Ane. Don't say. She knows, I know she knows, she's been told by everybody. It's just she's sixteen, and you'll have noticed nobody in this building's looking forward to it.", set: "aneNamed", choices: [ BYE ] },
        night: { say: "Hobb? I leave it on the ledge. Two plates came back the first year, wiped, with a drawing on the napkin. A little lamp. I've got them all. He's never once said where he learned to draw a lamp.", set: "handKnown", choices: [ BYE ] },
      },
    },
    "keeper-hall-xabat": {
      name: "Xabat, the wax-maker",
      start: "hi",
      nodes: {
        hi: { say: "Mind your sleeves. It never comes out. Forty pounds of red a year, I used to boil. It's four now, and three of that's candles.", when: [
          ["sealGoneDay", "There's a lump in the left-hand pot. I'm not going to fish it out. I'm not going to say what it's shaped like, either. My grandmother'd laugh till she was sick."],
          ["sealPressedDay", "It took a good impression, that's all I'll say about it. It's a well-made thing. I wish she'd been worse at it."],
        ], choices: [
          { say: "What's in the flat box?", to: "box", unless: "sealGone" },
          { say: "What makes it red?", to: "red" },
          { say: "Who cut the seal?", to: "cut", if: ["sealScar"], unless: "sealGone" },
          BYE ] },
        red: { say: "Beetles. Little ones, off a cactus. You wouldn't think a king would have so much to do with beetles. Nocheztli's the name on the old jar. My grandmother said it meant the blood of the prickly pear. I said that's disgusting, and she said, what did you think it was?", choices: [ ELSE, BYE ] },
        box: { say: "The King's seal. ... Look at it if you like. Everybody thinks it'll be heavier.", choices: [ ELSE, BYE ] },
        cut: { say: "You've sharp eyes. She was very proud of that seal. She said it was better than the real one, bar the thumb. She said the thumb was so she'd know it, if anybody ever asked. And nobody ever did, and she lived to be ninety. She used to stand in the square when they went up, and look at her hand.", choices: [ ELSE, BYE ] },
      },
    },
    "keeper-hall-warden": {
      name: "A Warden, on the door",
      start: "hi",
      nodes: { hi: { say: "In by the left, out by the right. I don't make the rules. Nobody does, they've been carved.", choices: [
        { say: "What happens if I go in by Out?", to: "b" }, BYE ] },
        b: { say: "A fellow did, once. Came out backwards through In, to put it right. We talk about him still.", choices: [ BYE ] } },
    },
    "keeper-hall-waiter": {
      name: "A woman, knitting",
      start: "hi",
      nodes: { hi: { say: "Two hundred and twenty-one. It was a scarf when I sat down. You'll want to step over that end of it.", choices: [
        { say: "What are you waiting for?", to: "b" }, BYE ] },
        b: { say: "Permission to stop. ... It's the pension. My husband's. They want proof he's gone up and proof he's not come down, and they'll take either, but they need both.", choices: [ BYE ] } },
    },
    "keeper-hall-new": {
      name: "A man, his first day",
      start: "hi",
      nodes: { hi: { say: "Is this the queue? I've only come about a drain. I told my wife I'd be back for dinner. Why's everyone looking at me like that?", choices: [
        { say: "Which dinner?", to: "b" }, BYE ] },
        b: { say: "... There's bedding in the corner. Rolled up. I thought it was somebody's washing.", choices: [ BYE ] } },
    },
    "keeper-hall-clerk": {
      name: "A clerk",
      start: "hi",
      nodes: { hi: { say: "I'm not whoever comes next, if that's what you were going to say. I'm only sat here till they do. It'll be six years in the spring.", choices: [
        { say: "Isn't that the same thing?", to: "b" }, BYE ] },
        b: { say: "They've never said. I've never liked to ask. If I'm him, then all this is mine.", choices: [ BYE ] } },
    },
    "keeper-hall-reader": {
      name: "A woman, reading the wall",
      start: "hi",
      nodes: { hi: { say: "There's one up there that's mine. I can't read. My gran showed me which it was. You go along to the crack and up four. I like to see it's still in its place.", choices: [
        { say: "Shall I read it to you?", to: "b" }, BYE ] },
        b: { say: "... Would you? No. No, don't. It might not say it. I've been saying good morning to it for thirty years.", choices: [ BYE ] } },
    },
    // ---- what can be looked at
    "thing-hall-roll": look("The roll of the gone-up", "A book as long as a child. Name, street, and the spring they went. Every page has been turned so often that its corner is gone, and then its edge, and the names nearest the edge have been written in again further in.", { hi: { set: "rollHeard", when: [
      ["hobbStruckDay", "A third of the way through there's a ruled line, very straight, with initials at one end of it and a large blot at the other. Somebody has drawn a small lamp in the blot."],
    ], choices: [ { say: "Turn to the end.", to: "end" }, { say: "Look for the lamp-man.", to: "eneko", if: "markelName", unless: ROLLED }, CLOSE ] }, nodes: {
      end: { say: "The last entry's eleven months old. Under it somebody has ruled the next line, ready, in pencil. It's been rubbed out and ruled again a good many times. The paper's gone thin.", choices: [ CLOSE ] },
      eneko: { say: "'Markel, lamp-man, Hall Square.' Every name here has a small tick by it for each year it was read. By his there's a tick, and next to each tick, in a different ink, very small, another.", choices: [ CLOSE ] } } }),
    "thing-hall-chair": look("The chair under the sheet", "The sheet's been washed so often it's nearly gone. You can see the shape of the arms through it. It isn't the shape of a chair for a tall man. The step in front is worn in the middle, by people stopping there.", { hi: { choices: [ { say: "Lift the sheet.", to: "lift" }, { say: "Look up.", to: "up" }, CLOSE ] }, nodes: {
      lift: { say: "Grey stone, much older than the room. The seat's been cut for somebody to sit cross-legged. There's a cushion on it, quite new, with a note pinned to it: 'In case.'", choices: [ CLOSE ] },
      up: { say: "Nine steps of people, painted, going up the wall. The bottom ones have faces and hats, and each holds out a hand to the next. By the fifth step they've no hats. By the seventh they've no faces. At the top there's only the gold seal, with somebody's head on it, side on. It's the one thing in the picture that's been kept clean.", choices: [ CLOSE ] } } }),
    "thing-hall-warrant": look("A warrant", "'The King, whose reign is long, calls to him ANE, of Hall Square, in her sixteenth year.' It's a beautiful copy. There's a curl on the H of 'his'. At the bottom there's a ring drawn for the seal, and nothing in it. The wax in the dish beside it has been melted and let go cold so many times that it's gone brown.", { hi: { set: ["warrantSeen", "aneNamed"], when: [
      ["sealPressed", "It's sealed. It's a very clean one. In the edge of the wax there's a thumb."],
      ["sealGone", "The ring for the seal is still empty. Somebody has begun to draw a goose in it."],
      ["aneTold", "It's been turned over, and somebody has done a sum on the back. Eleven, take away eleven."],
    ] } }),
    "thing-hall-notices": look("Notices, forty deep", "'Lost: one glove, sentimental.' 'The Hall reminds residents that the lower canal is not a street.' 'The Hall reminds residents that the lower canal is now a street.' 'Room wanted, must have ceiling.' Under those there are older ones, and under those a date nobody uses.", { hi: { choices: [ { say: "Lift a few.", to: "under" }, CLOSE ] }, nodes: {
      under: { say: "'By order: the spring seal is delayed. There is no cause for concern.' The next is the same, a year on. And the next. There are nine, and then a note saying that notices about the seal will no longer be posted.", choices: [ CLOSE ] } } }),
    "thing-hall-names": look("The names on the wall", "Before the roll was a book it was this wall. The names go up past where you can read, black, and here and there a red one. At the height of your hand the plaster's been touched so often that they've gone, and it's only a shine.", { hi: { choices: [ { say: "Ask what the red ones are.", to: "red" }, CLOSE ] }, nodes: {
      red: { say: "There's nobody to ask. But all the red ones are short, and there are never two on the same street, and beside each there's a tiny drawing, a drum, a bird, a boat.", choices: [ CLOSE ] } } }),
    "thing-hall-threads": look("A board of nails", "Each nail's a street, and the streets are in order, so that if you stand back it's the town. There's red thread on most of them, in every stage of rotting. Four nails side by side have none. You look again, and they're Rag Warren.", {}),
    "thing-hall-map": look("The town, on the wall", "It was painted when there was less of it. Three canals, four cuts, roofs in red and ochre. The Tower's done in gold, right in the middle. North of it the painter stopped. It isn't unfinished. There's an edge, quite careful, and then plaster.", { hi: { choices: [ { say: "Find the Hall.", to: "hall" }, CLOSE ] }, nodes: {
      hall: { say: "It isn't there. Where it should be there's a little square house with no roof, and people going into it carrying something on their heads. Books, you think. Or bread.", choices: [ CLOSE ] } } }),
    "thing-hall-wheel": look("The reading wheel", "Eight shelves on a wheel as tall as you, a book open on each, and a pedal. Whatever you do they all stay level. There's a cat hair on every one.", { hi: { choices: [ { say: "Pedal.", to: "turn" }, CLOSE ] }, nodes: {
      turn: { say: "It goes round with a noise like somebody thinking. A law about chimneys. A recipe for ink. A list of the King's dogs. A law about chimneys. You stop it at the dogs. There were forty, and the last is called Enough.", choices: [ CLOSE ] } } }),
    "thing-hall-shelves": look("The rolls", "Rolls, ledgers, sheaves tied with tape. The label on the end of the stack is in bars and dots, and under it in ink, and under that in pencil, 'NOT B'.", { hi: { choices: [ { say: "Pull one out.", to: "one" }, { say: "Pull out another.", to: "two" }, CLOSE ] }, nodes: {
      one: { say: "'Ben, of the Dyers' Cut, for shouting. Fined.' 'Ben, of the Dyers' Cut, for shouting. Fined.' In the margin of the seventh somebody has written what it was he shouted. It was a name. It was up at the Tower, every time.", choices: [ { say: "Pull out another.", to: "two" }, CLOSE ] },
      two: { say: "Weddings. The King's blessing on each, sealed, sixty to a page. In the spring the seals stop the weddings go on just the same, with a space after each, and after a few years they've drawn flowers in the spaces.", choices: [ CLOSE ] } } }),
    "thing-hall-gallery": look("The oldest shelves", "Up here the rolls aren't paper. Bark, and something like deerskin, folded back and forth like a fan, and painted. Whoever shelved them couldn't read them, and has put them in order of size.", { hi: { choices: [ { say: "Unfold one.", to: "fold" }, CLOSE ] }, nodes: {
      fold: { say: "A tree, with a bird at the top and a mouth at the bottom. People with bundles are walking into the mouth. They don't look frightened. They look like people getting in out of the rain.", set: "treeSeen", choices: [ CLOSE ] } } }),
    "thing-hall-drum": look("A brass drum of tickets", "'TAKE ONE', and a hand, pointing down. You turn the handle.", { hi: { when: [["hallTicket", "'TAKE ONE'. You've had yours. It's in your pocket. It's very well printed."]], choices: [ { say: "Take a number.", to: "take", unless: "hallTicket", set: "hallTicket" }, CLOSE ] }, nodes: {
      take: { say: "Seven, thirteen, a dot on its own, and then a bar with a dot over it. You count it twice. Sixty-one thousand, two hundred and twenty-six. The room looks up. Somebody moves along to make space for you.", when: [["boardRead", "Seven eight-thousands, thirteen four-hundreds, one twenty, and six. Sixty-one thousand, two hundred and twenty-six. You're quite proud of that, until you look at the board. The room moves along to make space for you."]], choices: [ CLOSE ] } } }),
    "thing-hall-board": look("The number board", "Four stone tiles, with red bars and dots. The third is a shell. There's a pole with a hook, for changing them, and the hook has a cobweb on it with a spider in it, and the spider looks settled.", { hi: { when: [
      ["rollTwoDay", "The tiles haven't moved, they've rusted there. But somebody's chalked a new number underneath, very large, and gone over it twice."], ["hobbStruckDay", "The tiles haven't moved, they've rusted there. But somebody's chalked a new number underneath, very large, and gone over it twice."],
      ["boardRead", "Seven, thirteen, none, nineteen. Sixty-one thousand, two hundred and nineteen. It hasn't moved."]] } }),
    "thing-hall-days": look("Scratches on the wall", "Days, in fives. They start low, at the height of a man sitting. Then there's a different hand, a little higher, that presses harder. Then a third. You count up to four thousand and stop, because somebody's looking at you quite kindly.", {}),
    "thing-hall-petitions": look("Petitions", "They come down a brass chute, and nobody's ever taken any away. It's up to the ceiling at the back. The ones at the bottom have turned to something like wood. There's a coal shovel, for the big days.", { hi: { choices: [ { say: "Read one from the top.", to: "top" }, { say: "Read one from the bottom.", to: "low" }, CLOSE ] }, nodes: {
      top: { say: "'To the King. I am seven. Our street is under the water and my school is in it. Please can you say if I still have to go.'", choices: [ { say: "Read one from the bottom.", to: "low" }, CLOSE ] },
      low: { say: "You can only read the end. '... and thank you, sire, for the last answer, it was a great comfort, and we have hung it up.'", choices: [ CLOSE ] } } }),
    "thing-hall-answers": look("Nine answers", "Nine pigeonholes, a petition in each, and on the back of each an answer. It's a lovely hand, round and slow, by somebody who was taught late and liked it.", { hi: { set: "handKnown", choices: [ { say: "Read one.", to: "one" }, { say: "Read the last.", to: "last" }, CLOSE ] }, nodes: {
      one: { say: "'Madam. You ask if it is all right to paint your door blue without leave. The Hall has considered it for eleven years and thinks blue is best.'", choices: [ { say: "Read the last.", to: "last" }, CLOSE ] },
      last: { say: "'Dear Pio. No, you do not still have to go. But I would keep up your sums. Yours truly.' There's a place for a name, and no name. There's a little lamp.", choices: [ CLOSE ] } } }),
    "thing-hall-cake": look("A cake", "Sixteen candles, not lit. It says ANE in icing, and round the edge somebody with a shakier hand has added 'on the occasion of'.", { hi: { set: "aneNamed", when: [["sealGoneDay", "Crumbs, and sixteen burnt-out candles. Somebody's put one of them in their buttonhole and thought better of it and put it back."], ["aneToldDay", "Only the plate. There's a clean ring on it where a cake was."], ["sealPressedDay", "Nobody's touched it. Somebody's straightened the knife."]] } }),
    "thing-hall-bare": look("A bed, stripped", "The boards, and a blanket folded on them in a very exact square. It smells of soap. On the wall by where the pillow would be there's the tail end of a tune, in pencil, five notes going up.", {}),
    "thing-hall-case": { name: "The judge's seat", start: "hi", nodes: {
      hi: { say: "You move the cloth, and sit. It's surprisingly low. All you can see over the desk is a man in the dock, who has stood up, and has his hat in both hands. 'Beltran, sir,' he says. 'It's about the goose.'", when: [["gooseFree", "It's a low chair, with a cloth over it. There's nobody waiting."], ["gooseGuilty", "It's a low chair, with a cloth over it. The gavel's still warm, or you think it is."]], choices: [
        { say: "Read out the charge.", to: "charge", unless: TRIED }, { say: "Get up again.", end: true } ] },
      charge: { say: "'That on the feast of the First Flood the accused did take, carry off or entice one goose.' There's a note on it from the last judge. 'A fine point: was it enticed?' And then only a drawing of a goose, rather good, and the ink runs out.", choices: [
        { say: "Did you take the goose?", to: "plead" } ] },
      plead: { say: "He breathes in. 'I did, sir. It was cold, and it was following me, and I opened my coat. I had it eleven years. It used to sleep on my feet. I never said, because nobody ever asked me, they only asked was I the accused. I'd like it to have been known, that's all.'", choices: [
        { say: "Guilty. One goose, to be repaid.", to: "guilty", set: "gooseGuilty" },
        { say: "Not guilty. It followed you.", to: "free", set: "gooseFree" },
        { say: "Adjourned.", to: "adjourn" } ] },
      guilty: { say: "The gavel makes a very small noise. He doesn't say anything. He puts his hat on, and then he takes it off, and then he says, 'thank you, sir,' and his whole back is different.", choices: [ { say: "Get up.", end: true } ] },
      free: { say: "The gavel makes a very small noise. 'Oh,' he says. 'So that's ... oh. Well, that's very good of you, sir.' He looks round at the benches, to see who he can tell.", choices: [ { say: "Get up.", end: true } ] },
      adjourn: { say: "'Right you are, sir,' he says, and sits down again. He's very nice about it.", choices: [ { say: "Get up.", end: true } ] } } },
    "thing-hall-docket": look("The judges' desk", "Papers squared, and dust on them you could write in. Someone has: 'Adjourned'. Behind you there's a hand painted on the wall as big as a door, with an eye in the palm. It's looking over your head.", { hi: { choices: [ { say: "Look at the top paper.", to: "top" }, CLOSE ] }, nodes: {
      top: { say: "'The Crown against Beltran. In the matter of one goose.' Adjourned, forty-one years ago, till the King's pleasure is known. There are three hundred more under it.", set: "caseKnown", choices: [ CLOSE ] } } }),
    "thing-hall-goose": look("A goose", "Stuffed, on a stand. A label: 'EXHIBIT.' It has the look of something that was much loved by somebody. There's a darn in one foot.", { hi: { when: [["gooseGuiltyDay", "The label's been turned over. On the back, new: 'Paid.' It has a ribbon on."]] } }),
    "thing-hall-judgements": look("Four judgements", "A man and a well. Two women and a loaf. A boy, a dog and a king. And one with a crowd in it. In each the end has been scraped away down to the stone. There's a brass plate: 'So that the bench may use its own judgement.'", {}),
    "thing-hall-glass": look("The glass on its stand", "It's trained on the Tower, on a window a very long way up. There's a lamp in it. You wait, and the lamp doesn't move, and after a while you find you've been counting. There's a pencil on a string and a card with four hundred ticks: 'still lit'.", { hi: { choices: [ { say: "Swing it down to the square.", to: "square" }, CLOSE ] }, nodes: {
      square: { say: "The fountain, and a woman on the edge of it with one shoe off, laughing at something. You feel you ought to have knocked.", choices: [ CLOSE ] } } }),
    "thing-hall-seals": look("The seals of the King's springs", "Red wax on purple, one for each spring they came down the stair. A crowned head, side on. They're all from the one stamp and they're all perfect. The last has no date by it. Someone has worn the corner of the glass, just there, leaning.", { hi: { set: "sealTrue" } }),
    "thing-hall-seals-new": look("The seals since", "The label's in a smaller hand: 'and subsequently'. The same crowned head. The last few hollows are empty. If you bend, the light catches the rim of the wax, and in the rim of every one, in the same place, there's a mark like the edge of a thumb.", { hi: { set: "sealScar" } }),
    "thing-hall-portraits": look("The stewards", "Eleven of them, in gilt, all with the same chain on and the same look, of somebody who's just been asked a question. The last frame has Aldric in it, younger. He's been painted with his hand over something on the desk.", {}),
    "thing-hall-ledger": look("The ledger of seals", "A line for each spring. 'Received.' 'Received.' 'Received, late.' 'Received.' Then one without a date. Then, in the same hand but smaller, 'Supplied.' And 'Supplied', and 'Supplied', down that page and the next, through three handwritings.", { hi: { set: "sealTrue", choices: [ { say: "Look at the last line.", to: "last" }, CLOSE ] }, nodes: {
      last: { say: "It's dated eleven months back. 'Supplied. One Tomas, clerk of this house, who sang.' The rest of the page has been left alone.", choices: [ CLOSE ] } } }),
    "thing-hall-boat": look("A toy boat and a drum", "They're on the box by the window, where he'd see them from the bed. The drum has a child's name inked on it, and it isn't Aldric. The boat's never been in water.", {}),
    "thing-hall-stamp": look("The King's seal", "Boxwood, no longer than your finger, with a gold face. It's lighter than you'd think. The head's beautifully cut. On the rim, where whoever held it was holding too tight, the blade has slipped and followed the edge of a thumb.", { hi: { set: "sealScar", when: [["sealGone", "The box is empty. There's the shape of it in the velvet, and a very faint smell of burnt wood."], ["sealPressed", "It's been put back clean. It's been put back facing the wall of the box."]], choices: [ { say: "Drop it in the pot.", to: "drop", if: "warrantSeen", unless: SEALED, set: "sealGone" }, CLOSE ] }, nodes: {
      drop: { say: "It floats, for a moment, looking up. Then the wax closes over it, and there's one bubble, and a smell like a pencil. That's all it was. You put the lid back on the box.", choices: [ { say: "Walk away.", end: true } ] } } }),
    "thing-hall-door": look("A front door", "Green stone, in its frame, standing in a cellar and leading to a wall. It has a knocker and a brass handle, and somebody has polished both. There's a mat.", { hi: { choices: [ { say: "Knock.", to: "knock" }, CLOSE ] }, nodes: {
      knock: { say: "It's a good, deep knock. It sounds like a house with a lot of rooms in it. You wait rather longer than you meant to.", choices: [ CLOSE ] } } }),
    "thing-hall-boxes": look("The strongboxes", "Each has a number in bars and dots, and a lump of red wax. 'Contents, various.' 'Contents, private.' 'Contents, regretted.' One of them hums, on a low note, if you lean on it.", { hi: { choices: [ { say: "Look for the oldest.", to: "old" }, CLOSE ] }, nodes: {
      old: { say: "It's no bigger than a loaf. The receipt's tied to it. 'To be called for on Thursday.'", choices: [ CLOSE ] } } }),
    "thing-hall-harp": look("Something under a cloth", "It's a harp. When you lift the corner every string on it is broken but one, and you've already guessed you're going to touch it.", { hi: { choices: [ { say: "Touch it.", to: "play", calm: 0.1 }, { say: "Don't.", end: true } ] }, nodes: {
      play: { say: "One note. It's in tune. Somebody has kept it in tune.", choices: [ CLOSE ] } } }),
    "thing-hall-letters": look("A table under a lamp", "A pile of petitions, a good pen, wax the colour of a brick. He's half way through one. 'Sir. You ask whether anybody reads these.' Then there's a crossing out, and then, 'Yes.' More are pegged on a string to dry.", { hi: { set: "handKnown" } }),
    "thing-hall-leaves": look("A book, opened out", "Stone feet, and eight leaves of plaster laid end to end, painted. A tree with roots at both ends. The same tree. The same. Then people, walking into it. Six of them, five, four. And then a leaf with nothing on it but blue.", { hi: { set: "treeSeen", when: [["moshkalSaid", "So this is the Moshkal, that was something longer once. Eight leaves, laid end to end. A tree with roots at both ends. The same tree. The same. Then people, walking into it. Six of them, five, four. And then a leaf with nothing on it but blue."]], choices: [ { say: "Look at the last leaf.", to: "last" }, CLOSE ] }, nodes: {
      last: { say: "It isn't finished. It's ruled up, and the ground's laid, and at the edge there's one thumb mark in red, where whoever it was picked up the brush and then, you suppose, was called away.", choices: [ CLOSE ] } } }),
    "thing-hall-books": look("Stone books", "They're books. They've covers of green stone and pages of plaster, folded back and forth, and they weigh what you'd think. There are bars and dots down the spines. Nobody has ever moved them. There's a clean line of dust in front of each one.", {}),
    "thing-hall-face": look("The door that is a face", "As big as the wall. Eyes of green stone, a row of teeth, and the mouth is a pair of doors, shut. Over the crack there are three lumps of the Hall's red wax, and a drip. The floor in front's worn into a hollow. That isn't from this Hall. That's from a very great many people going in.", { hi: { choices: [ { say: "Put your ear to it.", to: "ear" }, { say: "Look at the seals.", to: "seals" }, CLOSE ] }, nodes: {
      ear: { say: "Nothing. Then you notice that you're breathing in time with it.", choices: [ CLOSE ] },
      seals: { say: "They're good ones. There's no thumb in them. Whoever sealed this had the King's own seal, and was in a hurry.", set: "sealTrue", choices: [ CLOSE ] } } }),
  }, { "keeper-hall": remark,
    "keeper-hall-hobb": { shaken: "You've been up a way. It's in the hands. Sit by the lamp, it's a good lamp.", hollow: "Oh, I know that. I'd that look when I came down. Say your name. Go on. Every night, out loud, that's how you do it.", kind: "You shut the door quietly. I noticed that." },
    "keeper-hall-katalin": { shaken: "Sit. Drink. Don't talk. That's an order, and it's the only sort anyone keeps in this house." } });

  const ALDRIC = ["keeper-hall", "Aldric"], AUMERY = ["keeper-hall-aumery", "Aumery"], ANE = ["keeper-hall-ane", "Ane"], USOA = ["keeper-hall-usoa", "Usoa"], GORKA = ["keeper-hall-gorka", "Gorka"], HOBB = ["keeper-hall-hobb", "Hobb"], MARKEL = ["keeper-hall-hobb", "Markel"], ITZIAR = ["keeper-hall-itziar", "Itziar"], BELTRAN = ["keeper-hall-beltran", "Beltran"], KATALIN = ["keeper-hall-katalin", "Katalin"], XABAT = ["keeper-hall-xabat", "Xabat"], KNIT = ["keeper-hall-waiter", "The woman with the knitting"], NEW = ["keeper-hall-new", "The new man"], CLERK = ["keeper-hall-clerk", "A clerk"];
  window.Tale.add({
    things: [
      { key: "thing-hall-roll", at: [0, G + 1.15, 241.75], name: "read the roll", busy: ["hRoll"] },
      { key: "thing-hall-chair", at: [0, G + 1.25, 244.45], name: "look at the covered chair", busy: ["hThrone"] },
      { key: "thing-hall-warrant", at: [-3.1, G + 0.82, 241.08], name: "look at the warrant" },
      { key: "thing-hall-notices", at: [-6.9, G + 1.4, 232.2], name: "read the notices", busy: ["hNotice"] },
      { key: "thing-hall-names", at: [6.95, G + 1.45, 242.2], name: "look at the names" }, { key: "thing-hall-names", at: [-6.95, G + 1.45, 241.8], name: "look at the names" }, { key: "thing-hall-names", at: [6.95, G + 1.45, 236.3], name: "look at the names", busy: ["hWall"] },
      { key: "thing-hall-threads", at: [-7.38, G + 1.4, 232.9], name: "look at the threads", busy: ["hNails"] },
      { key: "thing-hall-map", at: [-7.4, G + 1.48, 241.25], name: "look at the map" }, { key: "thing-hall-map", at: [-7.4, G + 1.48, 239.15], name: "look at the map" },
      { key: "thing-hall-wheel", at: [-9.9, G + 1.25, 233.6], name: "turn the wheel", busy: ["hWheel"] },
      { key: "thing-hall-shelves", at: [-10.46, G + 1.35, 239.7], name: "look along the shelves" }, { key: "thing-hall-shelves", at: [-10.46, G + 1.35, 237.2], name: "look along the shelves" },
      { key: "thing-hall-gallery", at: [-14.9, M + 1.3, 239.5], name: "look at the old rolls" },
      { key: "thing-hall-drum", at: [7.6, G + 1.15, 236.35], name: "take a number" },
      { key: "thing-hall-board", at: [15.1, G + 1.48, 234.8], name: "read the board" },
      { key: "thing-hall-days", at: [15.2, G + 1.4, 232.6], name: "look at the scratches", busy: ["hDays"] },
      { key: "thing-hall-petitions", at: [9.2, G + 0.9, 242.6], name: "look at the heap", busy: ["hShovel"] },
      { key: "thing-hall-answers", at: [7.77, G + 0.78, 239.5], name: "look at the answered ones" },
      { key: "thing-hall-cake", at: [9.9, M + 1.0, 245.48], name: "look at the cake", busy: ["hBoard"] },
      { key: "thing-hall-bare", at: [12.9, M + 0.5, 231.7], name: "look at the bare bed" },
      { key: "thing-hall-case", at: [-11.59, F1 + 0.95, 244.75], name: "take the judge's seat", by: ["hDock"] },
      { key: "thing-hall-docket", at: [-11.59, F1 + 1.42, 244.0], name: "look at the desk", busy: ["hDock"] },
      { key: "thing-hall-goose", at: [-14.78, F1 + 1.25, 241.6], name: "look at the goose" },
      { key: "thing-hall-judgements", at: [-7.4, F1 + 1.48, 237.6], name: "look at the paintings" },
      { key: "thing-hall-glass", at: [0, F1 + 1.35, 227.5], name: "look through the glass" },
      { key: "thing-hall-seals", at: [-9, F1 + 0.84, 228.4], name: "look at the seals" }, { key: "thing-hall-seals-new", at: [9, F1 + 0.84, 228.4], name: "look at the seals" },
      { key: "thing-hall-portraits", at: [-8.2, F1 + 1.45, 229.95], name: "look at the portraits" }, { key: "thing-hall-portraits", at: [8.2, F1 + 1.45, 229.95], name: "look at the portraits" },
      { key: "thing-hall-ledger", at: [11.7, F1 + 0.82, 236.85], name: "read the ledger", busy: ["hLedger"] },
      { key: "thing-hall-boat", at: [8.05, F1 + 0.88, 235.4], name: "look at the toys" },
      { key: "thing-hall-stamp", at: [9.05, F1 + 0.9, 243.2], name: "look in the flat box" },
      { key: "thing-hall-door", at: [11.35, V + 1.1, 242.5], name: "look at the door" },
      { key: "thing-hall-boxes", at: [7.6, V + 1.2, 238.8], name: "look along the boxes", busy: ["hRack"] }, { key: "thing-hall-boxes", at: [3.7, V + 1.2, 241.0], name: "look along the boxes", busy: ["hRack2"] },
      { key: "thing-hall-harp", at: [10.25, V + 1.2, 235.6], name: "look under the cloth" },
      { key: "thing-hall-letters", at: [10.4, V + 0.8, 240.35], name: "look at the letters", busy: ["hNight"] },
      { key: "thing-hall-leaves", at: [-3.2, V + 0.5, 240.1], name: "look at the book" }, { key: "thing-hall-leaves", at: [-5.4, V + 0.5, 240.1], name: "look at the book" },
      { key: "thing-hall-books", at: [-4.2, V + 1.35, 234.95], name: "look at the books" },
      { key: "thing-hall-face", at: [-8.5, V + 1.25, 240.1], name: "look at the door" },
    ],
    heard: [
      { id: "hall-budge", who: [MARKEL, ITZIAR], if: "rollTwoDay", lines: [[1, "You've still got my other mitten."], [0, "I have not."], [1, "Dad."], [0, "... It's in my coat."]] },
      { id: "hall-steps", who: [MARKEL, ITZIAR], if: "hobbStruckDay", lines: [[0, "Who does the lamps now?"], [1, "A lad called Wim."], [0, "Does he trim them?"], [1, "He's never been told how."], [0, "... Is he about, do you know? This evening?"]] },
      { id: "hall-second", who: [ALDRIC, KATALIN], if: "sealGoneDay", lines: [[1, "That's your second slice."], [0, "Is it? I'll put it down as a first."], [1, "You can't do that."], [0, "Madam, I assure you, I've done a great deal worse."]] },
      { id: "hall-empty", who: [AUMERY, KATALIN], if: "sealPressedDay", lines: [[1, "I've laid four."], [0, "Yes."], [1, "I'll just, I'll leave it down."], [0, "Yes. I should leave it."]] },
      { id: "hall-late", who: [ALDRIC, AUMERY], if: "aneToldDay", lines: [[0, "Is there anything on the books, about a goose?"], [1, "There's one case, sir. Adjourned."], [0, "Then she'll be some time. Make a note."], [1, "I've made it, sir. I've made it in pencil."]] },
      { id: "hall-inkwell", who: [ALDRIC, ANE], unless: SEALED, set: "aneNamed", lines: [[1, "Was there something, sir?"], [0, "No. No. ... Are you fond of heights, Ane?"], [1, "I don't like the ladder."], [0, "No. Good. Very sensible. Carry on."]] },
      { id: "hall-queue", who: [GORKA, KNIT], unless: [...ROLLED, "petGorkaDay"], lines: [[1, "What'll you do, when they call you?"], [0, "I've got it all planned. I'll stand up."], [1, "And then?"], [0, "I've not got past standing up. It's a big moment."]] },
      { id: "hall-drain", who: [NEW, GORKA], lines: [[0, "Excuse me, is it always this quiet?"], [1, "It's busy today."], [0, "It's only a drain."], [1, "Mine's only a window. Do you play stones?"]] },
      { id: "hall-tray", who: [USOA, KATALIN], set: "handKnown", lines: [[0, "There was another in my tray. 'Blue is best.'"], [1, "Is that the door woman?"], [0, "She died in the spring. I took it round to the daughter."], [1, "What did she say?"], [0, "She went out and bought a brush."]] },
      { id: "hall-tea", who: [ALDRIC, XABAT], unless: "sealGone", lines: [[1, "You'll be wanting the good red, this month."], [0, "Not this month, I think."], [1, "I've had it warm since last month."], [0, "Then you had better let it cool, Xabat. There's no sense in wasting it."]] },
      { id: "hall-whisper", who: [ITZIAR, KATALIN], if: "markelName", unless: ROLLED, set: "itziarKnows", lines: [[1, "He's had his soup. In case anyone was wondering."], [0, "Nobody was wondering."], [1, "He ate the crust and all."], [0, "... He never used to like the crust."]] },
      { id: "hall-dock", who: [BELTRAN, CLERK], lines: [[1, "They say you were here before the desks."], [0, "I helped carry them up."], [1, "Weren't you under arrest?"], [0, "It was a very awkward corner. They needed a third."]] },
    ],
    dawns: { sealPressed: "sealPressedDay", sealGone: "sealGoneDay", aneTold: "aneToldDay", rollTwo: "rollTwoDay", hobbStruck: "hobbStruckDay", gooseFree: "gooseFreeDay", gooseGuilty: "gooseGuiltyDay", petGorka: "petGorkaDay", petKing: "petKingDay", petWho: "petWhoDay" },
  });

  // ---- what the town hears of it (regard.js)
  window.Regard.add({
    people: { "keeper-hall-gorka": "street", "keeper-hall-waiter": "street", "keeper-hall-new": "street", "keeper-hall-lady": "street", "keeper-hall-reader": "street", "keeper-hall-warden": "wardens" },
    deeds: {
      chair: { flag: "sealPressedDay", from: ["hall"], minds: { hall: 1, street: -2.5, inn: -2, healer: -1.5 } },
      noseal: { flag: "sealGone", from: ["hall"], quiet: true, minds: { hall: 2 }, out: { hall: -1.5, wardens: -2, street: 2, inn: 1.5 } },
      saidno: { flag: "aneToldDay", from: ["hall"], quiet: true, minds: { hall: 1 }, out: { wardens: -1, street: 2, inn: 1.5 } },
      present: { flag: "rollTwoDay", from: ["hall"], quiet: true, minds: { hall: 1.5 }, out: { hall: -4, street: -0.5 } },
      struck: { flag: "hobbStruckDay", from: ["hall", "street"], minds: { hall: 1, street: 2.5, inn: 2, crews: 0.5 } },
      goose: { flag: "gooseFree", from: ["hall"], minds: { hall: 0.5, street: 1, inn: 1 } },
      gander: { flag: "gooseGuilty", from: ["hall"], minds: { hall: 1, street: -0.5, wardens: 0.5 } },
      window: { flag: "petGorkaDay", from: ["hall", "street"], minds: { street: 1 } },
    },
    news: {
      chair: {
        hall: "It went up to the bell this morning. It was a very clean one. You held the candle, I'm told.", inn: "They've sent for another. Sixteen. I hear he'd been putting it off for a year, till somebody came in and told him it was the law.",
        street: "There's a girl called Ane gone up to sit in that window. My two are eleven and nine. I count, you know. I never used to count.", healer: "They brought her in to be weighed and looked at. There was nothing the matter with her. That's what I had to write down.",
      },
      noseal: { hall: "The box is empty. Nobody's said a word about it. I'm not saying one now." },
      "noseal!": {
        hall: "You've said it out loud, I hear. In a public house. He'd been so happy not knowing.", inn: "In the wax! I'd have paid to see it. No, I wouldn't. I'd have had to have seen it, then.",
        wardens: "The King's seal is a hanging matter. It's only that nobody can seal the paper for it.", street: "My two are eleven and nine. I'll not say thank you, because I never heard. But if you ever want your chimney done.",
      },
      saidno: { hall: "The second desk's empty. The Bens are done, right to the end. She'd ruled the page for the next one." },
      "saidno!": { wardens: "I'm told you know where a clerk got to. I'm told you're not going to say. I'll put 'was civil'.", street: "Is it true you can just say no? I said it to my brother-in-law this morning. It was lovely.", inn: "So she said no. I keep turning it over. You'd think somebody would have tried it before." },
      present: { hall: "There are two of them on the back row now. We don't look round." },
      "present!": { hall: "It was a small thing, and it was kept very carefully by a good many people for nineteen years. And then you were bought a drink.", street: "They say there's a dead man in the Hall's cellar, and he answers to his name. It's put me off my tea." },
      struck: {
        hall: "One name fewer. I have ruled the line myself. I had to look up how.", street: "The lamp-man's back! He was in the cellar! He's been round every post on the square with a cloth, telling them off.", inn: "He came in and asked for the usual, and it was a boy on the bar who'd never seen him. So he told him what it was. It took an hour.",
        crews: "You got a man off the roll? With a pen? There's a few of us might want a word with you.",
      },
      goose: { hall: "Not guilty, after all that. He's still in the dock. He says it's the draught he's used to.", inn: "The goose man's been acquitted. He bought everyone a half, and then he asked could he still say 'the accused'.", street: "He got off! My gran was at the first hearing. She said all along that goose followed him." },
      gander: { hall: "Guilty. He's asked for it in writing. He wants to frame it.", street: "They found against the goose man. It was somebody just walked in and sat down in the chair, I heard.", wardens: "We've a conviction. It's a goose, but I'll take it." },
      window: { street: "Gorka's been seen! He came out and stood on the steps, and he didn't know which way home was. We'd to point." },
    },
    said: {
      chair: "That there's a girl gone up, and that you stood by for it. They don't raise their voices. I'd rather they did.",
      noseal: "That the King's seal's gone in the wax pot. And that nobody did it. They're very firm about that, and then they look at you and go on being firm.",
      saidno: "That a clerk was sent for, and said no, and that somebody had told her she could.",
      struck: "That the lamp-man's been taken off the roll, by the lady with the cushions, and that it was you who asked her.",
      goose: "That it's not guilty, about the goose. There's a song started. It isn't finished.",
      gander: "That it's guilty, about the goose. They're split on it. There's a table over there not speaking to that table.",
      window: "That Gorka's got his window. They've been to look at it. It's a window.",
    },
    mine: {
      chair: "I told the steward to seal a warrant. It was for a girl of fifteen.", noseal: "I put the King's seal in the wax pot.", saidno: "I told a clerk she could say no, and she did.", present: "There's a man in the Hall's vault who's on the roll. I told him to sit with his daughter.",
      struck: "I got a man taken off the roll, by asking.", goose: "I sat in the judge's chair and let a man off a goose.", gander: "I sat in the judge's chair and found a man guilty of a goose.", window: "I asked the Hall to see Gorka about his window.",
    },
  });
})();
