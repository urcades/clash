// The crews' house at the Shooting Gallery, by the Pit
// (tools/tower-gallery-house.py): its rooms, the stand over the lane and
// the old ball court underneath, its people with their days (house.js),
// what they say (talk.js) and what there is to look at and overhear
// (tale.js).
//
// Its stories. **Two names on the slate**: Eneko fights to clear his sister
// Zurin's debt; Oyan to clear his own. Zurin loads the guns, and has filed
// the pin of Oyan's first round. Keep quiet (duelDud: Oyan dies), tell Vesk
// (duelTold: Eneko does), or have the thing settled as the lane was built
// to settle it, with the ball: Olin knows the rule (courtRule), Katalin
// will take money on it (oddsBall), and then Vesk may be asked (duelBall).
// It is always tomorrow night until one of them is chosen; the next morning
// shows which (`...Day`, tale.js).
// **The letter**: somebody wants to buy the stone ring off the lane's wall.
// **The thumb**: every stranger who is carried in from the lane's far end
// has the same scar on the left thumb, whatever face he has. Left open.
//
// The lane is laid in a ball court. Its words are Nahuatl: tlachtli, the
// court; olli, the rubber and the ball of it; tlachtemalacatl, the stone
// ring. The ball was struck with the hip, in a yoke. Putting it through the
// ring was so rare that who did it won the match outright and might claim
// the cloaks of the crowd, who ran for it; the Spanish friars wrote it down.
(() => {
  const G = 0.15, F1 = 4.35, F2 = 7.85, C = -3.0, L1 = 2.25, L2 = 6.1; // the floors, the stair's landings (m)
  const T1 = F1 + 0.28, T2 = F1 + 0.56, T3 = F1 + 0.84; // the stand's rows
  const N = {
    // the street, the gatehouse, the corridor behind the lane's end
    lan: [-128, 0, -225.2], lanN: [-128, 0, -201], lanS: [-128, 0, -300], lanGate: [-128, 0, -250], gate: [-141, 0, -250], corr: [-149.2, 0, -250], tableW: [-149.2, 0, -243], tableN: [-149.3, 0, -238.5], yardOut: [-150.1, 0, -232.7], mouth: [-157.2, 0, -249.6], lane1: [-157.2, 0, -245.6], lane2: [-163, 0, -245.6], court: [-168, 0, -245.6], court2: [-175.4, 0, -247.5], court3: [-178.2, 0, -247.5], ring: [-186.6, 0, -242.4],
    // the slate room
    step: [-142.6, 0, -225.2], frontN: [-142.6, 0, -221.4], frontS: [-142.6, 0, -228.3], in: [-145.6, G, -225.2], slE: [-147.4, G, -225.5], yardIn: [-150.1, G, -228.3], slM: [-150.1, G, -225.5], slC: [-152.8, G, -225.5], slW: [-155.3, G, -225.7], barIn: [-144.9, G, -227.7], bar: [-144.9, G, -228.6], cage: [-154.35, G, -226.4], cageIn: [-154.35, G, -228.1], cards: [-147.35, G, -223.6], cardsE: [-144.85, G, -224.3], cardsN: [-144.8, G, -222.7],
    leftDoor: [-148.05, G, -222.6], left: [-148.05, G, -220.6], leftW: [-149.4, G, -219.5], leftN: [-149.4, G, -217.1], stDoor: [-155.05, G, -223.0], hall: [-155.05, G, -220.9],
    // the gun room, the cold room, the yard behind
    gunDoor: [-156.3, G, -225.85], gun: [-158.5, G, -225.85], gunN: [-159.4, G, -224.1], gunS: [-160.2, G, -227.5], gunW: [-163.7, G, -227.5], cold: [-159.05, G, -221.5], coldN: [-159.6, G, -218.3], coldW: [-163.2, G, -220.0], coldD: [-163.2, G, -216.4],
    back: [-155.05, G, -216.0], backOut: [-155.05, 0, -214.2], graves: [-155.05, 0, -209.2],
    // the stair, and the old one down
    foot: [-152.7, G, -220.85], hallE: [-153.9, G, -220.95], up1: [-152.7, L1, -217.2], half1: [-152.7, L1, -216.3], half1b: [-154.0, L1, -216.3], down1: [-154.0, L1, -217.2], top1: [-154.0, F1, -220.7],
    downTop: [-156.4, G, -221.15], downFoot: [-156.4, C, -216.6], downTurn: [-156.4, C, -216.05], cellIn: [-158.0, C, -216.1], cellA: [-160.2, C, -216.45], cellM: [-160.35, C, -218.6], cell: [-160.8, C, -221.3], cellS: [-161.3, C, -224.2],
    // the first floor
    hall1: [-154.0, F1, -221.6], corrA: [-157.25, F1, -222.0], corrB: [-160.45, F1, -222.0], corrC: [-161.35, F1, -222.0], office: [-160.45, F1, -223.6], officeS: [-160.6, F1, -227.2], officeW: [-163.7, F1, -227.9], waitW: [-157.25, F1, -223.7], waitE: [-154.55, F1, -223.7], waitW2: [-157.15, F1, -225.8], waitE2: [-154.6, F1, -225.8], bunks: [-161.35, F1, -220.4],
    pass: [-152.4, F1, -222.0], passM: [-152.4, F1, -223.1], passS: [-152.4, F1, -229.2], kit: [-150.3, F1, -223.1], kitN: [-150.0, F1, -219.6], kitNE: [-146.0, F1, -219.9], kitE: [-145.6, F1, -223.05], balc: [-143.4, F1, -223.05],
    // the stand
    deck: [-152.4, F1, -231.0], deckE: [-153.1, F1, -235.1], deck1: [-157.7, F1, -235.1], deck2: [-164.2, F1, -235.1], deck3: [-172.0, F1, -235.1], deck4: [-182.3, F1, -235.1], aisE: [-154.2, F1, -232.35], rowC: [-155.3, T2, -232.35], aisM: [-166.9, F1, -232.35], rowE0: [-168.0, T2, -232.35], rowE: [-170.8, T2, -232.35], aisM2: [-166.9, F1, -231.3], rowG0: [-168.0, T3, -231.3], rowG: [-175.0, T3, -231.3], front4: [-187.2, F1, -235.1], aisW: [-187.2, F1, -232.35], rowI0: [-186.1, T2, -232.35], rowI: [-184.4, T2, -232.35], rowD: [-168.6, F1, -234.3],
    // the loft and the roof
    foot2: [-152.7, F1, -220.75], up2: [-152.7, L2, -217.75], half2: [-152.7, L2, -216.5], half2b: [-154.0, L2, -216.5], down2: [-154.0, L2, -217.75], top2: [-154.0, F2, -220.7], hall2: [-154.0, F2, -221.0], loft: [-158.4, F2, -220.75], loftS: [-160.2, F2, -224.4], loftW: [-164.0, F2, -221.0], roof: [-150.8, F2, -220.95], roofE: [-146.9, F2, -221.4], roofB: [-150.9, F2, -217.3],
  };
  const WAYS = [
    ["lanN", "lan"], ["lan", "lanGate"], ["lanGate", "lanS"], ["lanGate", "gate"], ["gate", "corr"], ["corr", "tableW"], ["tableW", "tableN"], ["tableN", "yardOut"], ["yardOut", "yardIn", "yard"], ["corr", "mouth"], ["mouth", "lane1"], ["lane1", "lane2"], ["lane2", "court"], ["court", "court2"], ["court2", "court3"], ["court3", "ring"],
    ["lan", "step"], ["step", "frontN"], ["step", "frontS"], ["step", "in", "front"], ["in", "slE"], ["in", "barIn"], ["barIn", "bar"], ["slE", "slM"], ["slM", "yardIn"], ["slM", "slC"], ["slC", "slW"], ["slW", "cage"], ["cage", "cageIn"], ["slE", "cards"], ["in", "cardsE"], ["cardsE", "cardsN"], ["slE", "leftDoor"], ["leftDoor", "left", "left"], ["left", "leftW"], ["leftW", "leftN"],
    ["slW", "stDoor"], ["stDoor", "hall", "stairs"], ["slW", "gunDoor"], ["gunDoor", "gun", "gun"], ["gun", "gunN"], ["gun", "gunS"], ["gunS", "gunW"], ["gunN", "cold", "cold"], ["cold", "coldN"], ["cold", "coldW"], ["coldW", "coldD"],
    ["hall", "back"], ["back", "backOut", "back"], ["backOut", "graves"], ["hall", "hallE"], ["hallE", "foot"], ["foot", "up1"], ["up1", "half1"], ["half1", "half1b"], ["half1b", "down1"], ["down1", "top1"], ["top1", "hall1"],
    ["hall", "downTop"], ["downTop", "downFoot"], ["downFoot", "downTurn"], ["downTurn", "cellIn"], ["cellIn", "cellA"], ["cellA", "cellM"], ["cellM", "cell"], ["cell", "cellS"],
    ["hall1", "corrA"], ["corrA", "corrB"], ["corrB", "corrC"], ["corrB", "office", "office"], ["office", "officeS"], ["officeS", "officeW"], ["corrA", "waitW", "wait-west"], ["hall1", "waitE", "wait-east"], ["waitW", "waitW2"], ["waitE", "waitE2"], ["corrC", "bunks", "bunks"],
    ["hall1", "pass"], ["pass", "passM"], ["passM", "passS"], ["passM", "kit", "kitchen"], ["kit", "kitN"], ["kitN", "kitNE"], ["kitNE", "kitE"], ["kitE", "balc", "balcony"],
    ["passS", "deck", "gallery"], ["deck", "deckE"], ["deckE", "deck1"], ["deck1", "deck2"], ["deck2", "deck3"], ["deck3", "deck4"], ["deck", "aisE"], ["aisE", "rowC"], ["deck2", "aisM"], ["aisM", "rowE0"], ["rowE0", "rowE"], ["aisM", "aisM2"], ["aisM2", "rowG0"], ["rowG0", "rowG"], ["deck4", "front4"], ["front4", "aisW"], ["aisW", "rowI0"], ["rowI0", "rowI"], ["deck2", "rowD"],
    ["hall1", "foot2"], ["foot2", "up2"], ["up2", "half2"], ["half2", "half2b"], ["half2b", "down2"], ["down2", "top2"], ["top2", "hall2"], ["hall2", "loft", "loft"], ["loft", "loftS"], ["loft", "loftW"], ["hall2", "roof", "roof"], ["roof", "roofE"], ["roof", "roofB"],
  ];
  const N_ = -Math.PI, S_ = 0, E_ = -Math.PI / 2, W_ = Math.PI / 2; // facing +z, -z, +x, -x
  const row = (k) => [-232.92, -231.92, -230.92][k];
  const SPOTS = {
    galGoneN: ["lanN", -128, 0, -201, 0, "away"], galGoneS: ["lanS", -128, 0, -300, 0, "away"],
    // the gatehouse, the table, the lane
    galGate: ["gate", -142.0, 0, -252.6, E_, "fold"], galGateN: ["gate", -142.0, 0, -248.3, E_, "fold"], galTable: ["tableW", -149.5, 0, -243, W_, "stand"], galGateSit: ["frontN", -143.65, 0, -221.2, E_, "sit"], galFrontSit: ["frontS", -143.65, 0, -228.5, E_, "sit"],
    galSweepLane: ["court2", -174.8, 0, -246.4, W_, "sweep"], galRing: ["ring", -187.6, 0, -241.0, N_ + 0.7, "look"], galRing2: ["ring", -186.2, 0, -240.8, N_ + 0.9, "stand"], galThrow: ["court3", -180.4, 0, -246.6, W_, "stand"], galThrow2: ["court3", -178.6, 0, -245.4, W_ + 0.3, "fold"],
    // the slate room
    galSlate: ["slW", -156.0, G, -224.0, W_, "chalk"], galBook: ["cageIn", -156.0, G, -228.5, N_, "count"], galBet: ["slW", -156.1, G, -226.6, S_, "stand"], galBar: ["bar", -146.6, G, -228.6, N_, "pour"], galStoolA: ["slE", -147.9, G, -227.05, S_, "stool"], galStoolB: ["slE", -146.7, G, -227.05, S_, "stool"],
    galStove2: ["slC", -152.3, G, -223.8, N_ - 0.6, "sit"], galStove: ["slC", -153.05, G, -222.7, E_, "sit"], galCards1: ["cards", -146.5, G, -222.95, E_, "sit"], galCards2: ["cardsN", -145.15, G, -222.6, W_, "sit"], galCards3: ["cardsE", -145.15, G, -223.35, W_, "sit"], galLong1: ["slC", -153.4, G, -227.15, S_, "sit"], galLong2: ["slC", -152.5, G, -227.15, S_, "sit"], galSweepSlate: ["slM", -150.6, G, -224.9, S_ + 0.5, "sweep"],
    // the gun room, the cold room, Left Things, the yard behind
    galBench: ["gunS", -162.3, G, -228.55, S_, "file"], galLoad: ["gunN", -162.0, G, -224.75, S_, "load"], galTest: ["gun", -158.0, G, -228.1, S_, "aim"],
    galVigil: ["coldN", -162.0, G, -218.2, S_, "stand"], galWash: ["coldN", -161.2, G, -218.2, S_, "tend"], galTrough: ["coldW", -164.6, G, -220.6, W_, "tend"], galTags: ["cold", -158.0, G, -219.4, E_, "touch"], galColdSit: ["coldN", -159.6, G, -217.3, W_, "sit"],
    galLeft: ["leftN", -147.0, G, -217.1, S_, "sit"], galLeftAsk: ["left", -147.3, G, -219.2, N_, "stand"], galBoots: ["leftW", -150.9, G, -219.4, W_, "look"], galGrave2: ["graves", -154.5, 0, -207.6, E_, "stand"], galGrave: ["graves", -155.6, 0, -208.4, W_, "stand"], galPlane: ["backOut", -152.0, 0, -214.4, N_, "file"],
    // under the house
    galBall: ["cell", -160.8, C, -222.7, E_, "touch"], galOlin2: ["cell", -160.5, C, -220.2, N_, "stand"], galWall: ["cellS", -161.0, C, -224.5, S_, "look"], galOlin: ["cellM", -159.0, C, -218.4, S_, "sit"], galBedO: ["cellM", -161.6, C, -215.5, S_, "lie"], galSweepC: ["cell", -161.4, C, -220.6, S_ + 0.4, "sweep"],
    // the office, the waiting rooms, the bunks, the kitchen
    galDesk: ["office", -162.45, F1, -224.5, S_, "count"], galOffer: ["officeS", -162.4, F1, -226.6, N_, "sit"], galBedV: ["officeW", -164.7, F1, -229.42, N_, "lie"], galWindow: ["officeS", -162.4, F1, -228.9, S_, "fold"],
    galWaitW: ["waitW2", -158.26, F1, -226.2, E_, "sit"], galWaitE: ["waitE2", -153.45, F1, -226.2, W_, "sit"], galVisitW: ["waitW", -157.0, F1, -225.0, W_, "stand"],
    galBunk1: ["bunks", -164.9, F1, -215.48, S_, "lie"], galBunk2: ["bunks", -162.9, F1, -215.48, S_, "lie"], galBunk3: ["bunks", -158.0, F1, -215.48, S_, "lie"],
    galRange: ["kitN", -149.9, F1, -216.55, N_, "stir"], galEat1: ["kit", -148.75, F1, -222.6, E_, "sit"], galEat2: ["kit", -148.75, F1, -224.4, E_, "sit"], galEat3: ["kitE", -147.05, F1, -222.6, W_, "sit"], galEat4: ["kitE", -147.05, F1, -223.5, W_, "sit"], galEat5: ["kitE", -147.05, F1, -224.4, W_, "sit"], galBalc: ["balc", -143.1, F1, -221.2, E_, "lean"],
    // the stand
    galRail1: ["deckE", -156.6, F1, -237.45, S_, "lean"], galRail2: ["deck2", -163.4, F1, -237.45, S_, "lean"], galBell: ["deck3", -169.5, F1, -236.6, S_, "stand"], galRail3: ["deck3", -174.4, F1, -237.45, S_, "lean"], galDoorway: ["deck", -154.0, F1, -230.6, S_, "fold"],
    galRowA: ["deck1", -159.0, T1, row(0), S_, "sit"], galRowB: ["deck1", -157.4, T1, row(0), S_, "cheer"], galRowC: ["rowC", -156.0, T2, row(1), S_, "sit"], galRowD: ["rowD", -168.6, T1, row(0), S_, "sit"], galRowE: ["rowE", -171.2, T2, row(1), S_, "cheer"], galRowF: ["deck3", -173.6, T1, row(0), S_, "sit"], galRowG: ["rowG", -175.4, T3, row(2), S_, "sit"], galRowH: ["deck4", -180.2, T1, row(0), S_, "cheer"], galRowI: ["rowI", -184.0, T2, row(1), S_, "sit"],
    // the loft, the roof
    galLoft1: ["loftW", -164.9, F2, -229.5, N_, "lie"], galLoft2: ["loftS", -160.0, F2, -229.5, N_, "lie"], galLoft3: ["loftW", -164.6, F2, -215.5, S_, "lie"], galLoftT: ["loft", -162.2, F2, -221.9, S_, "sit"],
    galLook: ["roofE", -145.6, F2, -222.6, E_, "sit"], galGlass: ["roofE", -145.9, F2, -221.69, E_, "glass"], galRoofSit: ["roof", -149.8, F2, -222.3, E_, "sit"], galBeans: ["roofB", -148.4, F2, -217.0, N_, "tend"], galDoves: ["roofE", -147.4, F2, -228.3, S_, "tend"],
  };
  const SET = ["duelDud", "duelTold", "duelBall"], DONE = ["duelDudDay", "duelToldDay", "duelBallDay"];
  const AWAY = [[0, "galGoneN"]];
  const CAST = [
    { name: "keeper-gallery", form: 1, outfit: "nomad", dye: "black", trim: "madder", kit: "dyed", day: [[0, "galTable"], [5.3, "galBedV"], [12.6, "galEat5"], [13.4, "galDesk"], [17.4, "galWindow"], [18.4, "galSlate"], [19.2, "galTable"]] },
    { name: "keeper-gallery-guard", form: 0, outfit: "peasant", dye: "woad", trim: "black", kit: "light", day: [[0, "galBunk1"], [4.6, "galGate"], [12.4, "galEat1"], [13.1, "galGate"], [19.7, "galEat1"], [21, "galCards1"], [22.6, "galBunk1"]] },
    { name: "keeper-gallery-night", form: 1, outfit: "peasant", dye: "russet", trim: "black", kit: "light", day: [[0, "galGateN"], [4.9, "galEat3"], [5.8, "galBunk2"], [14, "galGateSit"], [17, "galCards2"], [18, "galGateN"]] },
    { name: "keeper-gallery-smith", form: 0, outfit: "peasant", dye: "russet", trim: "linen", kit: "dyed", day: [[0, "galBunk3"], [6.2, "galEat2"], [7, "galBench"], [11.2, "galTest"], [12, "galBench"], [13, "galEat2"], [13.8, "galBench"], [18, "galStove"], [20.8, "galBench"], [23.4, "galBunk3"]] },
    { name: "keeper-gallery-loader", form: 1, outfit: "peasant", dye: "weld", trim: "woad", kit: "dyed", day: [[0, "galDoorway"], [2.4, "galLoft1"], [8, "galLoad"], [13, "galEat4"], [13.8, "galLoad"], [18.2, "galVisitW"], [19.6, "galLoad"], [22.4, "galDoorway"]],
      turns: [["duelToldDay", [[0, "galVigil"], [3, "galLoft1"], [9, "galGrave"], [12, "galLoad"], [22, "galVigil"]]], ["duelBallDay", [[0, "galLoft1"], [8, "galEat4"], [9, "galLoad"], [12.4, "galEat4"], [13.2, "galRing"], [16.4, "galBalc"], [18, "galLoad"], [22.6, "galLoft1"]]]] },
    { name: "keeper-gallery-eneko", form: 0, outfit: "peasant", dye: "madder", trim: "weld", day: [[0, "galWaitW"], [1.6, "galLoft2"], [9.4, "galRoofSit"], [11.4, "galTest"], [12, "galRoofSit"], [13, "galEat3"], [14, "galCards3"], [16.4, "galWaitW"]],
      turns: [["duelToldDay", AWAY], ["duelDudDay", [[0, "galStoolB"], [3, "galLoft2"], [11, "galRail2"], [15, "galStoolB"]]], ["duelBallDay", [[0, "galLoft2"], [8.6, "galRoofSit"], [12.4, "galEat3"], [13.2, "galRing2"], [17, "galBeans"], [18.8, "galStoolB"], [22, "galLoft2"]]]] },
    { name: "keeper-gallery-oyan", form: 0, outfit: "druid", dye: "green", trim: "linen", day: [[0, "galWaitE"], [2, "galGoneN"], [10, "galDoves"], [12.8, "galEat1"], [13.1, "galDoves"], [14, "galLong1"], [16, "galWaitE"]],
      turns: [["duelDudDay", AWAY], ["duelToldDay", [[0, "galGoneN"], [9, "galGrave2"], [11, "galGoneN"]]], ["duelBallDay", [[0, "galGoneN"], [12, "galThrow"], [16.6, "galOlin2"], [18.8, "galLong1"], [21, "galGoneN"]]]] },
    { name: "keeper-gallery-book", form: 1, outfit: "chiton", dye: "murrey", trim: "weld", kit: "dyed", day: [[0, "galBook"], [3.4, "galGoneN"], [12.2, "galLong2"], [15, "galBook"]] },
    { name: "keeper-gallery-bar", form: 0, outfit: "peasant", dye: "linen", trim: "madder", day: [[0, "galBar"], [3.8, "galGoneS"], [9.6, "galRange"], [13.2, "galBar"], [15.4, "galBalc"], [16.2, "galBar"]] },
    { name: "keeper-gallery-left", form: 1, outfit: "druid", dye: "woad", trim: "linen", day: [[0, "galGoneS"], [8.2, "galLeft"], [12.8, "galEat2"], [13.6, "galLeft"], [20.4, "galGoneS"]] },
    { name: "keeper-gallery-wash", form: 1, outfit: "chiton", dye: "linen", trim: "black", day: [[0, "galColdSit"], [1, "galWash"], [6, "galTrough"], [7, "galTags"], [8, "galGoneS"], [16.4, "galPlane"], [17.4, "galTags"], [18.4, "galStove2"], [21.6, "galWash"], [23, "galColdSit"]] },
    { name: "keeper-gallery-olin", form: 0, outfit: "peasant", dye: "russet", trim: "linen", prop: { kind: "broom", at: ["sweep"] }, day: [[0, "galOlin"], [1, "galBedO"], [5.4, "galSweepLane"], [8.6, "galOlin"], [10, "galWall"], [11, "galSweepC"], [13, "galSweepSlate"], [15, "galOlin"], [18, "galBall"], [19.4, "galOlin"]],
      turns: [["duelBallDay", [[0, "galBedO"], [5.4, "galSweepLane"], [8.6, "galOlin"], [12.6, "galThrow2"], [16.6, "galOlin"], [23, "galBedO"]]]] },
    { name: "keeper-gallery-lookout", form: 1, outfit: "peasant", dye: "green", trim: "weld", day: [[0, "galLook"], [2, "galGlass"], [3, "galLook"], [5, "galDoves"], [6, "galLoft3"], [13.4, "galLoftT"], [15, "galBeans"], [16.6, "galGlass"], [18, "galLook"], [21, "galGlass"], [22, "galLook"]] },
    { name: "keeper-gallery-widow", form: 1, outfit: "chiton", dye: "black", trim: "woad", day: [[0, "galGoneN"], [9.4, "galLeftAsk"], [11.4, "galBoots"], [12.6, "galFrontSit"], [15, "galLeftAsk"], [16, "galGoneN"]],
      turns: [["bootsGivenDay", AWAY]] },
    { name: "keeper-gallery-gent", form: 0, outfit: "chiton", dye: "murrey", trim: "linen", kit: "dyed", day: [[0, "galRail1"], [1.4, "galGoneN"], [13, "galOffer"], [16.6, "galGoneN"], [20.6, "galRail1"]],
      turns: [["duelBallDay", [[0, "galGoneN"], [15.8, "galLeftAsk"], [18, "galGoneN"]]]] },
    // the stand of a night: they come in with the dark and go out before the bakers
    { name: "keeper-gallery-crowd", form: 0, outfit: "peasant", dye: "woad", day: [[0, "galRowA"], [2.6, "galGoneN"], [20.1, "galRowA"]] },
    { name: "keeper-gallery-crowd", form: 1, outfit: "nomad", dye: "madder", trim: "weld", day: [[0, "galRowB"], [2.7, "galGoneN"], [20.2, "galRowB"]] },
    { day: [[0, "galRowC"], [2.2, "galGoneS"], [20.6, "galRowC"]], outfit: "peasant", dye: "linen" },
    { name: "keeper-gallery-regular", form: 1, outfit: "druid", dye: "black", trim: "linen", day: [[0, "galRowD"], [3, "galGoneS"], [19.8, "galRowD"]] },
    { day: [[0, "galRowE"], [2.4, "galGoneN"], [20.9, "galRowE"]], outfit: "nomad", dye: "weld" },
    { name: "keeper-gallery-medic", form: 0, outfit: "peasant", dye: "russet", kit: "light", day: [[0, "galRowF"], [2.5, "galGoneS"], [20.4, "galRowF"]] },
    { day: [[0, "galRowG"], [1.9, "galGoneN"], [21.2, "galRowG"]], outfit: "chiton", dye: "green" },
    { day: [[0, "galRowH"], [2.8, "galGoneS"], [20.7, "galRowH"]], outfit: "peasant", dye: "madder" },
    { day: [[0, "galRail3"], [2.3, "galGoneN"], [21, "galRail3"]], outfit: "peasant", dye: "weld", kit: "light" },
    { name: "keeper-gallery-crowd", form: 0, outfit: "chiton", dye: "russet", trim: "woad", day: [[0, "galRowI"], [2.6, "galGoneN"], [18.4, "galBet"], [21, "galRowI"]] },
    { name: "keeper-gallery-bell", form: 1, outfit: "nomad", dye: "woad", trim: "black", kit: "dyed", day: [[0, "galBell"], [2.8, "galGoneS"], [18.8, "galBell"]] },
    { day: [[0, "galStoolA"], [2.9, "galGoneS"], [17.6, "galStoolA"]], outfit: "peasant", dye: "russet" },
  ];
  const POSES = {
    fold: (set, arm) => { arm("right", 34, -14, 104); arm("left", 30, -14, 100); },
    look: (set, arm) => { arm("right", 34, 6, 96); arm("left", 26, -4, 88); },
    touch: (set, arm, t, i) => { arm("right", 74 + 4 * Math.sin(t * 0.4 + i), 4, 22); arm("left", 4, 5, 10); set("torso", 1, 6); },
    lean: (set, arm, t, i) => { for (const side of ["left", "right"]) arm(side, 34, 12, 74); set("torso", 1, 16); set("head", 1, -8 + 4 * Math.sin(t * 0.3 + i)); },
    chalk: (set, arm, t, i) => { arm("right", 118 + 6 * Math.sin(t * 1.7 + i), 4 + 8 * Math.sin(t * 0.9), 26); arm("left", 20, 4, 40); },
    pour: (set, arm, t, i) => { arm("right", 44 + 8 * Math.sin(t * 2.6 + i), 4, 62); arm("left", 42, 2, 66); set("torso", 1, 8); },
    stir: (set, arm, t) => { arm("right", 52 + 5 * Math.sin(t * 2.1), 6 + 9 * Math.cos(t * 2.1), 44); arm("left", 8, 10, 30); set("torso", 1, 10); },
    tend: (set, arm, t, i) => { arm("right", 48 + 8 * Math.sin(t * 1.3 + i), 6 + 5 * Math.sin(t * 0.7 + i), 40); arm("left", 44 + 6 * Math.sin(t * 1.1 + i * 2), 8, 46); set("torso", 1, 14); },
    file: (set, arm, t, i) => { const s = Math.sin(t * 5 + i); arm("right", 40 + 9 * s, 2, 62 - 14 * s); arm("left", 40, 14, 66); set("torso", 1, 14); },
    aim: (set, arm, t) => { const u = Math.sin(t * 0.5) > 0 ? 1 : 0.35; arm("right", 84 * u, -4, 12); arm("left", 78 * u, -16, 30); set("head", 0, 6 * u); },
    glass: (set, arm) => { arm("right", 78, 2, 96); arm("left", 74, -6, 58); set("torso", 1, 10); },
    sweep: (set, arm, t, i) => { const s = Math.sin(t * 2.2 + i); arm("right", 34, 2, 70); arm("left", 22, 0, 42); set("right-fingers", 0, 60); set("left-fingers", 0, 60); set("torso", 0, 13 * s); set("torso", 1, 9); },
    // sat: a round into its case, and into the tray; a page and a column of figures; on the edge of the bench, and up
    load: (set, arm, t, i, chair) => { const lift = chair(), s = Math.sin(t * 1.6 + i); arm("right", 44 + 6 * s, 0, 74 - 10 * s); arm("left", 42, -2, 76); set("torso", 1, 14); set("head", 1, 16); return lift; },
    count: (set, arm, t, i) => { arm("right", 46, 2 + 4 * Math.sin(t * 2.4 + i), 60); arm("left", 40, 10, 66); set("torso", 1, 10); set("head", 1, 14); },
    cheer: (set, arm, t, i, chair) => { const lift = chair(), u = Math.max(0, Math.sin(t * 0.6 + i * 1.7) - 0.6) / 0.4; arm("right", 34 + 116 * u, 10, 60 - 30 * u); arm("left", 34 + 90 * u, 10, 60 - 30 * u); set("torso", 1, 16 - 10 * u); return lift; },
  };
  // Whether feet `p` (m) are in the house, its steps and its yards with it
  const inside = (p) => p[1] > -4 && p[1] < 13 && p[0] > -188 && p[0] < -142.4 && ((p[0] > -166.4 && p[2] > -230.2 && p[2] < -204) || (p[1] > 3 && p[2] > -238.2 && p[2] <= -230));
  if (window.House) window.House.add({ id: "gallery", needs: "hearth-gallery", doors: "door-gallery-", inside, nodes: N, ways: WAYS, spots: SPOTS, cast: CAST, poses: POSES, rests: ["file", "sweep", "chalk", "aim", "stir", "pour"] });

  // ---- what they say
  const BYE = window.Talk.BYE, CLOSE = { say: "Leave it.", end: true };
  const boss = window.Talk.REMARKS["keeper-gallery"], guard = window.Talk.REMARKS["keeper-gallery-guard"];
  const ELSE = { say: "Something else.", to: "hi" };
  window.Talk.add({
    "keeper-gallery": {
      name: "Vesk, who runs the Gallery",
      start: "hi",
      nodes: {
        hi: { say: "New face. Guns are on the table after dark, they're loaded, they're lent. You walk into the lane holding one, somebody walks in at the other end holding another. One of you walks out.", when: [
          ["duelBallDay", "Forty coats. I had two hundred people on that stand and they went down one stair like water down a sink, holding their collars shut. I've not laughed since I was nine. Guns are on the table after dark. Same as ever. Some nights."],
          ["duelToldDay", "I paid the carpenter myself. I don't do that. Guns are on the table after dark, loaded, lent. The girl checks them twice now. She checks them and she doesn't look up."],
          ["duelDudDay", "Oyan's gun clicked. They do click. I've had it off the table and looked at it, and I've put it back. Guns are lent after dark. You want one or don't you?"],
          ["laneWon", "You walked out. Good. I'd a coat ready for you, and Garbi hates getting them ready for nothing. The guns go back on the table. There's always another one for the far end."],
        ], choices: [
          { say: "Put me in the lane.", to: "lane", if: "mindCruel" },
          { say: "Who do I fight?", to: "who" },
          { say: "Oyan's first round is a dud. The pin's filed.", to: "dud", if: "dudKnown", unless: SET },
          { say: "Settle Eneko and Oyan with the ball instead.", to: "ball", if: "courtRule", unless: SET },
          { say: "Is the ring on the wall for sale?", to: "ring", if: "ringLetter" },
          { say: "What do I get?", to: "get" },
          { say: "Is this allowed?", to: "law" },
          { say: "Whose house is this?", to: "house" },
          BYE ] },
        who: { say: "Whoever's at the far gate. Pit fighters who got tired of the guild's dull blades. Debtors. Volunteers, so they tell me.", choices: [
          { say: "Who brings them?", to: "brings" },
          { say: "They've all got the same scar on the thumb.", to: "thumb", if: "thumbSeen" }, ELSE, BYE ] },
        brings: { say: "That's a good question and I stopped asking it. It gets dark, the bell goes, I look down the lane and there's a man stood at the end of it. I've never hired one. I've never paid one either. Nobody's ever come asking for his wages.", choices: [ ELSE, BYE ] },
        thumb: { say: "I've seen it. I shook hands with one, once, for something to do, and I felt it. ... Don't say it out loud on the stand. They come here to see somebody die. I don't know what they'd do if they found out he doesn't.", choices: [ ELSE, BYE ] },
        get: { say: "You get to walk out. The house gets the rest. Take it up with the Hall if you don't like it. They won't come down here after dark either.", choices: [ ELSE, BYE ] },
        lane: { say: "Tonight. Whoever walks in the other end, take as long as you like with them. The crews pay extra for long.", choices: [ BYE ] },
        law: { say: "The guild keeps the Pit, the Hall keeps the guild, and nobody keeps the Warren. The gate's chained by day. That's as legal as we get.", choices: [ ELSE, BYE ] },
        house: { say: "It was a boarding house. It burnt, with the boarders. I was one of them. I bought what was left for eleven silver, because nobody else would sleep in it. I'd have paid twelve.", choices: [
          { say: "Why not leave?", to: "leave" }, ELSE ] },
        leave: { say: "And do what? I know where all the doors are. You've no idea how much that's worth to me, knowing where all the doors are.", choices: [ ELSE, BYE ] },
        dud: { say: "Say that again, and say it quieter. ... The girl. It's her brother on the other side of it. No. Don't tell me why, I can count. Two hundred people pay me because it's level. It's the only level thing in the Warren.", choices: [
          { say: "Then make it level.", to: "level" },
          { say: "Is there another way to settle it?", to: "ball", if: "courtRule" },
          { say: "Maybe I looked at it wrong.", to: "wrong" } ] },
        level: { say: "I'll load Oyan's myself. Same gun, same night, a good round in it. I won't say anything to her. She'll know when she hears it. ... You did right. You'll notice it doesn't feel like anything.", set: "duelTold", choices: [
          { say: "Good night.", end: true } ] },
        wrong: { say: "Maybe you did. Go and look again. I'm at the table till it's light.", choices: [ BYE ] },
        ball: { say: "Olin's been at you. The ball! There's a rule, I know there's a rule, he's told me the rule every winter for twenty years. The crews paid to see a death. Who's going to pay to watch two men fall over a ball?", when: [
          ["oddsBall", "Katalin says she'll take money on it? Katalin does? ... She's not wrong about money. She's wrong about everything else. Both their debts stand on it, mind. Whoever loses still owes. And if nobody comes, I'll have two men in the lane and a table full of guns."],
        ], choices: [
          { say: "Tomorrow night, then. The ball.", to: "balled", if: "oddsBall", set: "duelBall" },
          { say: "I'll find somebody who'd pay.", to: "pay", unless: "oddsBall" },
          { say: "Never mind.", end: true } ] },
        pay: { say: "Ask at the cage. If there's odds on a thing, there's people. That's the only law I ever saw work every time.", choices: [ BYE ] },
        balled: { say: "Tell the old man to see to his ball. And tell him if it's perished I'm not buying another. ... What does he use, does he know? Grease? Get him some grease.", choices: [
          { say: "I'll tell him.", end: true } ] },
        ring: { say: "You've been on my desk. ... A gentleman up the hill wants it for a garden. He'd have a fountain come through it. It's more than this house has made in five years. I've had the letter open for a week and I keep putting the lamp on it.", when: [
          ["duelBallDay", "It was. I wrote back. I said it's in use."],
        ], choices: [
          { say: "Would you take it?", to: "take", unless: "duelBallDay" }, ELSE, BYE ] },
        take: { say: "Olin says the town stands on it. He says that about the drains as well. ... I measured the wall last night. I don't know what for. It'd leave a hole about so big.", choices: [ ELSE, BYE ] },
      },
    },
    "keeper-gallery-guard": {
      name: "Ganix, at the gate",
      start: "hi",
      nodes: {
        hi: { say: "Gallery opens after dark. Before that it's a burnt-out block and you're a stranger standing in it. The house is open, mind. You can go round and have a drink like anyone.", when: [
          ["duelBallDay", "They took my coat. I wasn't even watching! I was on the gate! He came out with the ball under his arm and looked at my coat, and I thought, well, fair's fair."],
        ], choices: [
          { say: "What happens after dark?", to: "dark" },
          { say: "Why chain the gate, if the house is open?", to: "chain" },
          { say: "Do you ever go in the lane?", to: "lane" },
          BYE ] },
        dark: { say: "Vesk lends you a gun, and you find out if you're any good with it. Bring nothing you'd miss. If there's something you would miss, leave it with Garbi.", choices: [ BYE ] },
        chain: { say: "It says it's shut. People like a thing to be shut. If it was open all day they'd only walk through it to get to the baker's.", choices: [ BYE ] },
        lane: { say: "I've swept it. I've carried one end of a stretcher down it. I had a go once, from the far wall, with nobody there. Missed.", choices: [ BYE ] },
      },
    },
    "keeper-gallery-night": {
      name: "Sorne, on the gate",
      start: "hi",
      nodes: {
        hi: { say: "Open. Table's on your right, stand's up through the house, the lane's in front of you. If you're only here to watch, don't stand in front of me. It looks bad for the gate.", choices: [
          { say: "Do they ever try to run?", to: "run" },
          { say: "What do you do by day?", to: "day" },
          BYE ] },
        run: { say: "One a month. I let them. I look at my boots. Vesk says, 'did you see which way he went?' and I say, 'who?' We've been doing that for six years.", choices: [
          { say: "And his debt?", to: "debt" }, BYE ] },
        debt: { say: "Goes up on the slate in the kitchen, with the milk. It's a long way down that slate. I don't think anybody's ever read to the bottom.", choices: [ BYE ] },
        day: { say: "Sleep. Then I sit out the front and look at people going home. You can tell who's got soup on. They walk like they're being pulled by it.", choices: [ BYE ] },
      },
    },
    "keeper-gallery-smith": {
      name: "Unax, who mends the guns",
      start: "hi",
      nodes: {
        hi: { say: "Other side! Other side, this one's for show. ... There. Now. What?", when: [
          ["duelBallDay", "Other side! ... It was quiet last night. I came out to see what was wrong. I never saw the stand from there with everyone on it looking up."],
        ], choices: [
          { say: "How did you lose the ear?", to: "ear" },
          { say: "Do you make these?", to: "make" },
          { say: "Could a round fail to go off?", to: "dud", unless: SET },
          { say: "Do you watch the duels?", to: "watch" },
          BYE ] },
        ear: { say: "Which year? You put a barrel in the vice, you tie a string on it, you go round the corner and pull. Thirty years of that. It isn't the bang that does it. It's that you always put the same ear round the corner to listen.", choices: [ BYE ] },
        make: { say: "Mend. The barrels come down from the Tower on a cart, in straw, and there's never a maker's mark on them, and they're better than I could do. I put a stock on. I put my name on the stock. That's most of what a trade is.", choices: [ BYE ] },
        dud: { say: "One in four hundred. I test the lot. That's what the barrel of sand's for. ... I'd two clicks on Tuesday out of one tray. I said to Zurin, that's queer. She said, what? I said, that's QUEER. And she'd gone up to see her brother.", set: "dudHint", choices: [
          { say: "Whose tray was it?", to: "tray" }, BYE ] },
        tray: { say: "She sets out one for each of them the night before. It's on her table now. I don't touch it. You don't touch another person's tray.", set: "dudHint", choices: [ BYE ] },
        watch: { say: "I listen. With this one. I can tell you what was fired and how far off and if the spring wants doing. And then I hear the other thing, and I go and stand by the stove.", choices: [ BYE ] },
      },
    },
    "keeper-gallery-loader": {
      name: "Zurin, who loads",
      start: "hi",
      nodes: {
        hi: { say: "Don't lean on the table, please. Everything on it's counted.", when: [
          ["duelBallDay", "Lean on it if you like. It's only brass. ... He couldn't see the ring! He ran at it, and it was the lamp! I've got him spectacles. He's walking about the yard reading things out to me."],
          ["duelToldDay", "Everything's counted. I do it out loud now. ... He looked up at the stand, before. He never could see that far. He waved anyway, at about where I'd be."],
          ["duelDudDay", "Everything's counted. It's right tonight. It was right last night, all but one. He tapped it on his palm, Oyan did. He looked at it like it was a hen that wouldn't go in."],
        ], choices: [
          { say: "Whose tray is this?", to: "tray", unless: SET },
          { say: "One of Oyan's rounds has been filed.", to: "filed", if: "dudSeen", unless: SET },
          { say: "Unax had two clicks out of one tray.", to: "clicks", if: "dudHint", unless: ["dudKnown", ...SET] },
          { say: "Your brother is one of the two on the slate.", to: "brother", unless: SET },
          { say: "What do you owe?", to: "owe" },
          { say: "What will you do now?", to: "now", if: DONE[2] },
          BYE ] },
        tray: { say: "The left's Eneko's. The right's Oyan's. For tomorrow night. It's always done the day before, so nobody can say it was done in a hurry. Would you mind not touching it?", choices: [ BYE ] },
        clicks: { say: "He's deaf. He hears clicks in his soup. ... I was trying something. It was a bad batch. They're all counted, you can see they're all counted. Please don't stand so close to the tray.", choices: [ BYE ] },
        brother: { say: "It's my debt. Four winters of rent, and my mother's cough. He came down here and said, put me up for it, and they put him up for it, and he told me at supper. He'd already eaten his. He said, don't let yours get cold.", choices: [
          { say: "Is he any good?", to: "good" }, BYE ] },
        good: { say: "He's lovely. He can't hit a wall. He thinks nobody knows. He says he's saving the shot for the night. ... Oyan can shoot. Oyan can take the head off a match.", choices: [ BYE ] },
        filed: { say: "Shut the door. ... Only the first. It'll click, and Eneko will be running, he's fast, and by the time... It's one click. Oyan's a stranger. He's a nice man. He gave me an egg. I've got one brother.", set: "dudKnown", choices: [
          { say: "I haven't seen anything.", to: "quiet", set: "duelDud" },
          { say: "I can't keep that to myself.", to: "tell" },
          { say: "There has to be another way.", to: "way" } ] },
        quiet: { say: "Thank you. Thank you. Don't come tomorrow. Would you not? I don't want anyone there I'd have to look at.", choices: [
          { say: "Good night.", end: true } ] },
        tell: { say: "No. I know. You've got that sort of face. Vesk's at the table when it's dark. You'd be doing it properly, wouldn't you? It'd be fair. I keep hearing how fair it is.", choices: [
          { say: "I'm sorry.", end: true } ] },
        way: { say: "Find me one. I've been round and round it. There's an old man lives under the floor who says the lane was never built for this. He says it to everyone. He says it to the wall. Down the back stair, if you want to hear it too.", set: "olinHint", choices: [ BYE ] },
        owe: { say: "Eleven silver, it was. It's nineteen now. It's thirty with the coffin. They put the coffin on first, so it's there. Mattin says that's just how it's done.", when: [
          ["duelBallDay", "Nothing. Katalin turned the page over to show me. It's only blank on the back, there's nothing special about it. I asked if I could have it."],
          ["duelToldDay", "Nothing. It clears if he fights. It doesn't say he has to win. I read it all the way down, after."],
          ["duelDudDay", "Nothing. It's cleared. He won. He bought me a drink, and we sat there with them."],
        ], choices: [ BYE ] },
        now: { say: "Load. Somebody's got to, and I'm good. And they asked for the ball again, one night in the week. I've told Vesk I'll count the crowd in and I'll count their coats out.", choices: [ BYE ] },
      },
    },
    "keeper-gallery-eneko": {
      name: "Eneko, on the slate",
      start: "hi",
      nodes: {
        hi: { say: "Hello! Is that... no, sorry, I thought you were somebody. Come in, sit down, mind the bucket. Did you see my name? It's the top one. She does a lovely E.", when: [
          ["duelBallDay", "There's a bird on that chimney. Did you know about the birds? You can see each one. And there's writing on everything. Nobody ever told me there was this much writing."],
          ["duelDudDay", "People keep shaking my hand. I didn't do anything. It clicked, and he just stood there, he looked so puzzled. I think he said a name. I was six feet off by then. That's when I could see him."],
        ], choices: [
          { say: "Are you frightened?", to: "afraid", unless: SET },
          { say: "Can you shoot?", to: "shoot", unless: SET },
          { say: "Read me what's on that wall.", to: "read", if: "enekoShoot", unless: SET },
          { say: "Your sister loads the guns.", to: "sister", unless: SET },
          { say: "What was the name he said?", to: "name", if: DONE[0] },
          { say: "How did the match go?", to: "match", if: DONE[2] },
          BYE ] },
        afraid: { say: "I've been sick in the bucket. That's just supper. I'm not frightened of the fellow. I'm frightened of the stand. All those people, and I'll walk out there and bow to the wrong end.", choices: [ BYE ] },
        shoot: { say: "I'm saving it. You don't want to go using it all up in practice. I had a go at Unax's barrel this morning. It's a very good barrel. There's not a mark on it.", set: "enekoShoot", choices: [ BYE ] },
        read: { say: "It says... it's some sort of a list. ... All right. There's a wall. Is it that wall? Don't tell Zurin. I can see about as far as my own boots. It's fine! They'll give us a minute, and I'll run at him till he gets clear.", set: "enekoBlind", choices: [
          { say: "Oyan can take the head off a match.", to: "match2" }, BYE ] },
        match2: { say: "Can he? Good for him. Well, it's got to be somebody who's good, hasn't it? It'd be horrible if it was somebody who wasn't.", choices: [ BYE ] },
        sister: { say: "She does. So it's all been counted by somebody who likes me. Not many people walk out there and can say that.", choices: [ BYE ] },
        name: { say: "'Clover.' I asked about. I thought it'd be his wife. It's a hen. ... I'm going to have to go and see to them, aren't I? He's a little girl up by the North Gate. I'm going to have to go and knock.", choices: [ BYE ] },
        match: { say: "I lost! I was awful! I ran the wrong way and I scored on myself. Then it came down off the wall and he turned round, and it was just this sound. Like a cork. And nobody said anything. And then two hundred people all remembered they had a coat on.", choices: [ BYE ] },
      },
    },
    "keeper-gallery-oyan": {
      name: "A quiet man by the wall",
      names: [["oyanMet", "Oyan, on the slate"], [DONE[2], "Oyan, who put it through the ring"]],
      start: "hi",
      nodes: {
        hi: { say: "Clover. Button. Old Speckle. The one that limps. ... Sorry. I'm not talking to you. Well. I am now. Oyan. I'm the other name.", when: [
          ["duelBallDay", "Forty coats. My girl's had them all on. She's picked the worst one, it's got a fur collar with a face on it. The hens are frightened of it. ... I'm going to learn to do that again on purpose."],
          ["duelToldDay", "I put my first one over his head. I thought he'd drop his. He kept on running at me, smiling. I'd two more, and there wasn't time to think of a hen."],
          ["oyanMet", "Clover, Button. ... Hello. Sit, if you like. I don't mind it, before. It's nice when somebody comes in who isn't measuring me."],
        ], set: "oyanMet", choices: [
          { say: "Who's Clover?", to: "hens", unless: DONE[2] },
          { say: "What do you owe?", to: "owe", unless: DONE },
          { say: "What do you think of Eneko?", to: "eneko", unless: SET },
          { say: "Would you settle it another way, if you could?", to: "way", if: "courtRule", unless: SET },
          { say: "How did it feel?", to: "feel", if: DONE[2] },
          BYE ] },
        hens: { say: "My daughter's hens. She named them. I say them over when my hand's going. By the time I've got to the one that limps it's stopped. There's seven, but you never need seven.", set: "henKnown", choices: [
          { say: "Does she know you're here?", to: "daughter" }, BYE ] },
        daughter: { say: "She thinks I'm night watchman at a mill. She asked me what they mill. I said, 'oh, corn.' She said, 'at night?'", choices: [ BYE ] },
        owe: { say: "A cart, and a horse, and a man's leg. It was icy. I've had four walks down that lane to clear it and this makes five. I'm good at it. Isn't that a thing to find out. Forty years old, and I find out what I'm good at.", choices: [ BYE ] },
        eneko: { say: "He came and shook my hand. He shook it a bit to the left of where it was. I thought, oh no. ... He's through that wall. There's a knot out of it. We wished each other good luck through it, and then neither of us knew how to stop.", choices: [
          { say: "Could you miss him?", to: "miss" }, BYE ] },
        miss: { say: "Then it goes again the next night, and the next. They've paid, you see. I've thought about it a good deal. I've thought about it by lamplight and I've thought about it with the hens.", choices: [ BYE ] },
        way: { say: "The ball? With the old man? I played it in the street, with a cabbage. We all did. ... I'd fall over. I'd fall over in front of two hundred people. I'd love to.", choices: [ BYE ] },
        feel: { say: "Like dropping something down a well and not hearing it land. And then I heard it land. The old man was stood in the gate with his hand flat on the wall. He said, 'there it is.' As if he'd put it down somewhere, and somebody'd found it.", choices: [ BYE ] },
      },
    },
    "keeper-gallery-book": {
      name: "Katalin, who keeps the book",
      start: "hi",
      nodes: {
        hi: { say: "Evens on Oyan, nines on Eneko, a hundred on neither. I don't take buttons, I don't take teeth, and I don't take 'I'll see you right.' What are you after?", when: [
          ["duelBallDay", "I paid out at a thousand to one. One woman. She'd put a copper on it 'to be kind.' I counted it out to her and my hand shook, and I've never been so happy. Next week it's nine hundreds."],
          ["duelToldDay", "Book's shut for an hour. I'd nines on Eneko and nobody'd taken it. Not one. I've never minded a clean sheet before."],
          ["duelDudDay", "Nines came in. Eleven people had it. They were very loud. ... I've written 'misfire' in the margin. I write small, in the margin."],
        ], choices: [
          { say: "Can I bet?", to: "bet" },
          { say: "What about odds on the old ball game?", to: "ball", if: ["courtRule"], unless: ["oddsBall", ...SET] },
          { say: "How do you make the odds?", to: "odds" },
          { say: "Eneko can't see past his own boots.", to: "blind", if: "enekoBlind", unless: SET },
          { say: "Whose are the pictures along the wall?", to: "faces" },
          BYE ] },
        bet: { say: "Not you. You might walk in the lane, and then where would I be? I don't take money off people who might be the horse.", choices: [ BYE ] },
        odds: { say: "I look at their shoes. A man who means to be here Thursday gets his heels done. Oyan's had his done. The boy's are his father's, with paper in.", choices: [ BYE ] },
        blind: { say: "Sh. I know. He came to put a copper on himself, and he tried to give it to the hat stand. I made him nines so nobody'd ask me why it wasn't ninety.", choices: [ BYE ] },
        faces: { say: "Nine wins. Get nine and you're painted, and you eat free. Five of them had it done. If you go and look, you'll see they've all got the same painter and none of them has got the same colour of alive.", choices: [ BYE ] },
        ball: { say: "Nobody'll pay to see two men chase a ball. They can see that in any street. It wants something that can't happen. ... What's the most a man could do at it?", choices: [
          { say: "Put it through the stone ring.", to: "ring" },
          { say: "I'll think about it.", end: true } ] },
        ring: { say: "That? Up there? With his hip? When was that last done? ... Never? Not once that anyone's written down? Oh. Oh, that's lovely. That's a thousand to one. I could fill the stand on that. They'd come for the thousand and they'd stay for the falling over.", set: "oddsBall", choices: [
          { say: "Would you tell Vesk so?", to: "tell" } ] },
        tell: { say: "You tell. Say I'll take money on it. Vesk has known me fourteen years and has never once heard me say I'd take money on a thing I wouldn't.", choices: [ BYE ] },
      },
    },
    "keeper-gallery-bar": {
      name: "Mattin, behind the bar",
      start: "hi",
      nodes: {
        hi: { say: "What'll it be? There's ale, and there's the other thing, and you don't want the other thing. There's a pot on upstairs if you've not eaten.", when: [
          ["duelBallDay", "What'll it be? It's all on Katalin's lady today. The one with the thousand. She came in, ordered for everybody, and went and hid in the yard."],
          ["duelToldDay", "What'll it be? I'm keeping it quiet in here. His sister's just through there, and you can hear a laugh through that wall."],
        ], choices: [
          { say: "Ale.", to: "ale", give: "ale" },
          { say: "Something hot.", to: "stew", give: "stew" },
          { say: "What's the other thing?", to: "other" },
          { say: "What do they drink, before?", to: "before" },
          { say: "Do you like it here?", to: "like" },
          BYE ] },
        ale: { say: "There. It's flat. It's been flat since the fire. I think it got a fright.", choices: [ { say: "What do they drink, before?", to: "before" }, BYE ] },
        stew: { say: "Beans off the roof, and a bone that's seen some service. Squash in it. My gran's. Eat it while it's hot, it sets.", choices: [ BYE ] },
        other: { say: "Unax cleans barrels with it. A man had two glasses once and told me what I'd be doing when I died. I'll be on a chair, reaching for something. So I don't have a chair in here.", choices: [ BYE ] },
        before: { say: "Water. Every one of them. They come in saying 'give me the biggest you've got,' and I put water in it, and they drink it down and say, 'that's better.' I charge them for water, too. I'm not a liar.", choices: [ BYE ] },
        like: { say: "I'd a place on the square. Nice place. People sat in it for hours and told me about their knees. Here they come in and they say thank you. You notice that. They look right at you and say it.", choices: [ BYE ] },
      },
    },
    "keeper-gallery-left": {
      name: "Garbi, of Left Things",
      start: "hi",
      nodes: {
        hi: { say: "Left, or fetching? If it's left, I want a name on it. If it's fetching, I want you to describe it first. You'd be surprised who comes in and describes a better coat.", when: [
          ["duelBallDay", "Left, or fetching? Forty coats, and nobody's come for one! They're proud of it! There's a man goes about in his shirt telling people."],
          ["bootsGivenDay", "Left, or fetching? ... She came for them, first thing. She put them on. They're four sizes big. She walked home in them, down the middle of the road."],
        ], choices: [
          { say: "What do people leave?", to: "leave" },
          { say: "There's a woman asking after some boots.", to: "boots", if: "widowMet", unless: ["bootsGiven", "bootsGivenDay"] },
          { say: "Is there anything from a man I fought?", to: "mine", if: "laneWon" },
          { say: "How long do you keep it?", to: "keep" },
          BYE ] },
        leave: { say: "Rings, mostly. They come off at the last minute, with spit. Then there's letters, keys, a set of teeth, a dog. The dog was fetched. I made sure the dog was fetched.", choices: [ { say: "How long do you keep it?", to: "keep" }, BYE ] },
        keep: { say: "A year and a day, it says on the card. I wrote the card. I've things here from before the fire, off people from before the fire. If I threw it out I'd have to decide which day.", choices: [ BYE ] },
        boots: { say: "I know. Brown, stitched on the left with red. Third shelf. She describes them perfectly. She describes them every day. And I say, 'have you a name for me?' and she won't say it. If she says it he's dead, you see. And I'm not to give a thing out with no name.", choices: [
          { say: "Write down that I fetched them.", to: "fetch", set: "bootsGiven" },
          { say: "It's only a card.", to: "card" } ] },
        card: { say: "It is only a card. There are eleven hundred things in this room, and it's the only thing that's mine.", choices: [ BYE ] },
        fetch: { say: "You? ... Name? ... Boots, brown, red stitch. Fetched. There. I'll put them on the end, by the door. If somebody should take them off the end, I shan't see it. I've terrible eyes when I want them.", choices: [ BYE ] },
        mine: { say: "No. And that's odd, now you ask. All the ones from our side leave something. The ones from the far end never do. Pockets empty. Not a crumb, not a button. As if they'd been put in the clothes that minute.", set: "farEmpty", choices: [ BYE ] },
      },
    },
    "keeper-gallery-wash": {
      name: "Arantza, who sees to them",
      start: "hi",
      nodes: {
        hi: { say: "Come in or stay out, but shut it, it's the cold that does the work. This one doesn't mind you.", when: [
          ["duelBallDay", "Look at that. An empty slab. I scrubbed it anyway. Then I sat on it and ate a pear."],
          ["duelToldDay", "I did the boy myself, no help. She came and held the lamp. He'd paper in his shoes. I've put him by the wall that gets the sun."],
          ["duelDudDay", "The tall one had a list in his pocket. Seven names. I thought it was his children. I've been asking about for seven children."],
          ["laneWon", "Shut it behind you. ... That's yours, that one. From the other night. I don't say it to be unkind. I think people should know which."],
        ], choices: [
          { say: "Who was he?", to: "who" },
          { say: "What are the papers on the wall?", to: "tags" },
          { say: "Do you believe they go anywhere?", to: "where" },
          { say: "Garbi says the far-end men have empty pockets.", to: "thumb", if: "farEmpty" },
          { say: "The seven names. They're hens.", to: "hens", if: ["henKnown", DONE[0]] },
          BYE ] },
        who: { say: "From the far end. They don't come with a name. I give them one, for the paper. This is Tuesday. He's the fourth Tuesday. ... Do you want to see a thing? You'll wish you hadn't.", choices: [
          { say: "Show me.", to: "thumb" },
          { say: "No.", to: "no" } ] },
        hens: { say: "... Hens. ... Well, thank God. Thank God for that. I've been lying awake over Clover.", choices: [ BYE ] },
        no: { say: "Quite right. I've often thought I'd sleep better if I'd said no to me.", choices: [ BYE ] },
        thumb: { say: "Left hand. There. A white scar, across the thumb, like the top of a letter. The one before had it. He was a head taller, and dark. The one before that was old. I look every time now. It's always the left thumb. It's always that scar.", set: "thumbSeen", choices: [
          { say: "Brothers?", to: "brothers" },
          { say: "Have you told anyone?", to: "told" } ] },
        brothers: { say: "Two hundred and eleven of them? I've met some mothers. No. I'll tell you what I think, and then I'll be washing. I think it's one man, and he's very tired, and somebody keeps getting him up.", choices: [ BYE ] },
        told: { say: "I told Vesk. Vesk said, 'does he complain?' ... I put marigolds with them now. In case he's counting.", choices: [ BYE ] },
        tags: { say: "One each. The name, if there's a name. What they had on. What they said, if they said something. It's nearly always 'oh.' People save up all their lives for it and then it's only 'oh.'", choices: [ BYE ] },
        where: { say: "The old people under us had them go down to the ball court. The dead did, to play for it. Olin'll tell you. So it might be they don't have far to go, from here. It might be that's kind.", choices: [ BYE ] },
      },
    },
    "keeper-gallery-olin": {
      name: "Old Olin, who sweeps",
      start: "hi",
      nodes: {
        hi: { say: "Feet! ... Go round. That's the middle, you're on the middle. Nobody stands on the middle unless they've been asked.", when: [
          ["duelBallDay", "Feet! No. No, stand on it. Stand on it, you've earned it. Did you hear it? It's got a sound. I'd told people it had a sound, and I'd never heard it. I'd only been told."],
          ["duelToldDay", "Feet. ... I put the ball away again. It's no weight at all. I don't know why it took me so long."],
        ], choices: [
          { say: "The middle of what?", to: "middle" },
          { say: "Zurin says you know another way to settle it.", to: "rule", if: "olinHint", unless: ["courtRule", ...SET] },
          { say: "What's that ball?", to: "ball" },
          { say: "Tell me the rule again.", to: "rule", if: "courtRule", unless: SET },
          { say: "Vesk says the ball. Tomorrow night.", to: "yes", if: "duelBall", unless: DONE[2] },
          { say: "Did you play?", to: "play" },
          BYE ] },
        middle: { say: "The tlachtli! The court! That up there, that lane they shoot each other in, it's the top half of a ball court. Two walls and a ring on each. This was where they got ready. It's all on the wall there, if you hold the lamp up. They've only gone and forgotten the ball.", choices: [
          { say: "What was it for?", to: "for" }, BYE ] },
        for: { say: "For this! For when two men couldn't both be right. You didn't kill him. You put your hips in a stone yoke and you hit the ball at him till one of you was sorry. My grandad used to say more was settled in that court than in the Hall, and with less talk.", set: "olinHint", choices: [
          { say: "Is that still the law?", to: "rule", unless: SET }, BYE ] },
        rule: { say: "Never unmade. It's cut over the ring, only they've limewashed it: who's owed a death in the court may take the ball for it. Both have to be willing. And the one who keeps the court has to say yes. That's Vesk. I've asked Vesk every winter. Vesk says, 'who'd pay?'", set: "courtRule", choices: [
          { say: "And who would?", to: "pay" }, BYE ] },
        pay: { say: "I don't know about money. I know there's a woman upstairs in a cage who doesn't know about anything else. Tell her about the ring. Nobody's put it through the ring since before there was a before.", choices: [ BYE ] },
        ball: { say: "Olli. It's tree's blood, boiled and wound. It's older than the house. It weighs what a baby weighs. Go on, press it. ... It pushes back, doesn't it? Everything else in this town, you press it and it just gives.", choices: [ BYE ] },
        yes: { say: "... Say it again. No. Don't, I heard. I'll want goose fat. I'll want the yokes out, and the sand raked, and somebody small to hold the lamp up at the ring, and I'll want to sit down. In a minute. I'll sit down in a minute.", calm: 0.3, choices: [
          { say: "Good night, Olin.", end: true } ] },
        play: { say: "Once. I was eleven. There were six of us left who knew it. We played in the snow, with nobody watching. My uncle hit it so high it went over the wall, and it was dark, and we all just stood there and waited. It never came down. That's how it finished.", when: [
          ["duelBallDay", "Once, I used to say. Twice! He made me have a go this morning, in the lane, in my slippers. I hit it four feet. It was the best thing I've ever done."],
        ], choices: [ BYE ] },
      },
    },
    "keeper-gallery-lookout": {
      name: "Chori, on the roof",
      start: "hi",
      nodes: {
        hi: { say: "Don't stand up there, they'll see you. Nobody's looking. But they'd see you.", choices: [
          { say: "Who are you looking out for?", to: "who" },
          { say: "What can you see from here?", to: "see" },
          { say: "What happened to this half of the house?", to: "fire" },
          { say: "Are those beans?", to: "beans" },
          BYE ] },
        who: { say: "Wardens. If I see one I ring the little bell, and everybody hides, and the Warden goes by. There's one comes on purpose. He's sweet on Sorne. We all hide for him twice a week.", choices: [ BYE ] },
        see: { say: "The Pit. The quay, if you lean. Lamps in the Tower, all the way up till they're too small. I count them. There's the same number every night. I've seen one go out and I've seen one come on, and it's always been the same number after.", choices: [ BYE ] },
        fire: { say: "Before me. A lamp and a curtain. Vesk was the only one got out this side, and there's a door on this landing Vesk won't have painted. It's got hands on it. Low down, on the inside.", choices: [ BYE ] },
        beans: { say: "Beans, maize, squash, all in together. The maize holds the beans up, and the squash keeps the sun off everybody's feet. My mum calls them the sisters. They do really well up here. It's all the ash.", choices: [ BYE ] },
      },
    },
    "keeper-gallery-widow": {
      name: "A woman asking after boots",
      start: "hi",
      nodes: {
        hi: { say: "Brown. Stitched in red on the left, where he caught it on a gate. A nine and a half. You haven't seen them?", when: [
          ["bootsGiven", "She says to look on the end by the door in the morning. She says she's terrible eyes. ... I haven't said his name to anyone. You needn't ask me."],
        ], set: "widowMet", choices: [
          { say: "Whose are they?", to: "whose", unless: "bootsGiven" },
          { say: "They're on the third shelf.", to: "shelf", unless: "bootsGiven" },
          { say: "I'm sorry.", to: "sorry" } ] },
        whose: { say: "They're boots. I'm only asking about some boots.", choices: [ { say: "I'll keep an eye out.", end: true } ] },
        shelf: { say: "I know they are. I can see them from here. I come and see them. I just can't seem to do the next bit.", choices: [ { say: "I'll speak to Garbi.", end: true } ] },
        sorry: { say: "What for? He's late, that's all. He's always late. He'll want them when he comes, his feet'll be soaked.", calm: 0.1, choices: [ { say: "Good night.", end: true } ] },
      },
    },
    "keeper-gallery-gent": {
      name: "A gentleman with a handkerchief",
      start: "hi",
      nodes: {
        hi: { say: "One doesn't come for the shooting. One comes for the court. Do look at the ring, there, on the wall. No, not at that, they'll have that moved in a minute. The ring.", when: [
          ["duelBallDay", "I've come about my coat. It was my father's. It has a fur collar. She has asked me to describe it, and I have described it, and she says there's a little girl very fond of it."],
        ], choices: [
          { say: "You want to buy it.", to: "buy", if: "ringLetter", unless: DONE[2] },
          { say: "What is it?", to: "what" },
          BYE ] },
        what: { say: "A tlachtemalacatl. I've been practising that. There are four left in the world and this is the only one nobody's put in a museum or a church. It has bullets in it. I could weep.", choices: [ BYE ] },
        buy: { say: "Ah. The good Vesk has been showing my letter about. Yes. I'd have it cleaned. I'd have it set in the lawn, with a jet of water through the middle. People would see it, you understand. It'd be looked after. It would never have to do anything again.", choices: [
          { say: "It's not a thing for a lawn.", to: "lawn" }, BYE ] },
        lawn: { say: "My dear, nothing is. That's what lawns are for.", choices: [ BYE ] },
      },
    },
    "keeper-gallery-crowd": {
      name: "Somebody on the stand",
      start: "hi",
      nodes: { hi: { say: "Budge up, I can't see. No, sit, sit, there's room. You get a better view from the end but you get the smoke. Have you got any nuts?", choices: [
        { say: "Do you come often?", to: "b" }, BYE ] },
        b: { say: "Every night but washday. It's warm, and there's people. When it goes quiet, right before, two hundred of us all holding our breath. Where else do you get that? I live on my own.", choices: [ BYE ] } },
    },
    "keeper-gallery-regular": {
      name: "A woman with her knitting",
      start: "hi",
      nodes: { hi: { say: "I don't watch. I come with my sister, she likes it. I'm turning a heel. Is he down yet?", choices: [
        { say: "Which one's your sister?", to: "b" }, BYE ] },
        b: { say: "She passed, it'd be two years now. It's a good seat, though. You'd lose it if you stopped coming.", choices: [ BYE ] } },
    },
    "keeper-gallery-bell": {
      name: "The timekeeper",
      start: "hi",
      nodes: { hi: { say: "One stroke and they go. I used to do three, two, one, but it only upset people.", choices: [
        { say: "Have you ever not rung it?", to: "b" }, BYE ] },
        b: { say: "Once. My arm wouldn't. There was a girl down there, and it wouldn't go up. So they stood and looked at each other for a bit, and one of them laughed. And then somebody else rang it for me.", choices: [ BYE ] } },
    },
    "keeper-gallery-medic": {
      name: "A man with a bag on his knees",
      start: "hi",
      nodes: { hi: { say: "I'm not a doctor. I did two years. I sit by the stair in case, and I've never once been quick enough. But they like to see the bag.", choices: [
        { say: "Why come, then?", to: "b" }, BYE ] },
        b: { say: "Because one night it'll be a leg. I'm very good on legs.", choices: [ BYE ] } },
    },
    // ---- what can be looked at
    "thing-gal-slate": { name: "The slate", start: "hi", nodes: { hi: { say: "ENEKO. OYAN. Chalk, big, gone over twice. Tallies beside each. Under them the night's small business, rubbed out and written on so many times that the black has gone grey, and under the grey, if you tilt your head, other names, dozens deep.", when: [
      ["duelBallDay", "ENEKO. OYAN. Somebody's drawn a ring round the two of them. Under it, in Katalin's small hand: 1000 : 1. PAID."],
      ["duelToldDay", "ENEKO. OYAN. Nobody's wiped the top one. There's a clean patch under it where somebody started to, and stopped."],
      ["duelDudDay", "ENEKO. OYAN. The second one's been struck through with a ruler."],
    ], choices: [ { say: "Read the names underneath.", to: "under" }, CLOSE ] },
      under: { say: "Tuesday. Tuesday. A man called Ott. Tuesday. Somebody has spelt a name wrong and the next hand has kept it wrong. Near the bottom, faint and very neat, the first of all: VESK, and a stroke through it, and then the stroke rubbed out.", choices: [ CLOSE ] } } },
    "thing-gal-tray": { name: "The loader's table", start: "hi", nodes: { hi: { say: "Two trays, five rounds in each, set out on green cloth like silver. A card on the left says E, and one on the right says O. Between them, a very small file.", when: [
      [DONE[2], "The two trays are empty. Someone's put a hen's egg in each."],
      [SET[0], "Two trays, five rounds in each. You don't look closely. That's what you said."],
    ], choices: [
      { say: "Look closely at the rounds.", to: "look", unless: SET }, CLOSE ] },
      look: { say: "You'd miss it. The first round on the right has a bright place on its base, no bigger than a pinhead, where the cap's been filed flat. The hammer would come down on nothing. It would only click.", set: "dudSeen", choices: [ CLOSE ] } } },
    "thing-gal-letter": { name: "A letter on the desk", start: "hi", nodes: { hi: { say: "Thick paper, a seal, a purse beside it with the string still tied. '...the carved ring from the north wall of your yard, for my garden, and my own men to take it down, so you'd be put to no trouble. I'm told you have little use for it...' The sum is written out in words.", when: [
      ["duelBallDay", "The same letter, turned over. On the back, a draft: 'Sir, it is in use.' It's been written out four times, to get it right."],
    ], set: "ringLetter", choices: [ CLOSE ] } } },
    "thing-gal-ledger": { name: "The house book", start: "hi", nodes: { hi: { say: "What came in and what went out. Candles, sand, brass, goose, coffin, coffin, coffin. A column headed 'lent' with nothing ever carried over from it. Every Friday, a line with no name: '2 silver, North Gate, for the hands on the door.' It goes back to the fire.", choices: [ CLOSE ] } } },
    "thing-gal-wall": { name: "The painted wall", start: "hi", nodes: { hi: { say: "Red men, long as fish, in the air. They've yokes at their hips and their hands held out of the way. The ball is black, and as big as their heads. On the left it leaves a hip. In the middle it's going through a ring of stone. On the right, nobody's looking at it. Everybody in the crowd is running.", choices: [
      { say: "Why are they running?", to: "run" },
      { say: "Look at the marks along the bottom.", to: "marks" }, CLOSE ] },
      run: { say: "They're holding on to their cloaks. One at the back's got his over his head already. Behind them comes the man who did it, arms wide, laughing, and somebody with a very long basket.", choices: [ CLOSE ] },
      marks: { say: "Bars and dots: a bar's five, a dot's one. A tally of matches. You count four hundred and six. Then there's a last dot, begun, and the brush lifted off it. The red has run a little. Then only wall.", choices: [ CLOSE ] } } },
    "thing-gal-ball": { name: "The ball", start: "hi", nodes: { hi: { say: "Black, the size of a head, as heavy as a full bucket. It has a cushion of its own. The skin's gone fine as an old hand's. It smells of smoke and rain.", choices: [
      { say: "Press it.", to: "press", calm: 0.1 }, CLOSE ] },
      press: { say: "It gives, and then it gives back. It's warm. It's been very patient.", choices: [ CLOSE ] } } },
    "thing-gal-yokes": { name: "Two stone yokes", start: "hi", nodes: { hi: { say: "Horseshoes of polished stone, one green, one grey, made to be worn on the hip. You try the grey. You can't stand up in it. Inside the curve, where it would lie against a man, there's a frog carved. It's been worn almost smooth, from the one side.", choices: [ CLOSE ] } } },
    "thing-gal-ring": { name: "The stone ring", start: "hi", nodes: { hi: { say: "It stands out from the wall well over your head: a stone wheel on edge, red once, a row of small carved stars about the rim. The hole's hardly wider than the ball would be. There are bullets in it, flat and bright, like coins somebody's thrown for luck.", when: [
      ["duelBallDay", "There's a smear of goose fat on the inside of the hole. Low, on the left. Nobody's to clean it off."],
    ], choices: [ CLOSE ] } } },
    "thing-gal-tags": { name: "The papers on the wall", start: "hi", nodes: { hi: { say: "A nail and a paper for each. 'Ott. Grey coat. Said oh.' 'Tuesday. Nothing in pockets.' 'A girl, would not give it. Good teeth. Said is it over.' 'Tuesday.' They go up past where you can read.", choices: [
      { say: "Look for the oldest.", to: "old" }, CLOSE ] },
      old: { say: "Bottom corner, by the skirting. It isn't a paper, it's a scrap of curtain, scorched on one side. No name. 'Got as far as the door.' It's in Vesk's writing.", choices: [ CLOSE ] } } },
    "thing-gal-rings": { name: "A tray of rings", start: "hi", nodes: { hi: { say: "Sixty or so, each on a slip with a name, and a date, and in a different ink, sometimes, a second date. Those are the ones that were fetched. There's one made of horseshoe nail. There's one with a word inside: 'back by supper.'", choices: [ CLOSE ] } } },
    "thing-gal-hens": { name: "Seven hens on the wall", start: "hi", nodes: { hi: { say: "Drawn in charcoal by somebody who can't draw, low down, where you'd look if you were sitting with your head in your hands. Clover, Button, Old Speckle, one that limps. Each a little steadier than the one before.", set: "henKnown", choices: [ CLOSE ] } } },
    "thing-gal-knot": { name: "A knot out of the boards", start: "hi", nodes: { hi: { say: "A hole the size of a thumb, polished by a great many eyes. There's a room just like this one on the other side.", choices: [
      { say: "Look through.", to: "look" }, CLOSE ] },
      look: { say: "A bench, a bucket, a candle. Along the edge of the hole, very small, on both sides, people have written 'good luck.' You can only read half of them from here.", choices: [ CLOSE ] } } },
    "thing-gal-bell": { name: "The bell", start: "hi", nodes: { hi: { say: "Bronze, cracked, off a ferry. One stroke to begin. There's no stroke for the end; the timekeeper says you can generally tell.", choices: [ CLOSE ] } } },
    "thing-gal-glass": { name: "The long glass", start: "hi", nodes: { hi: { say: "Brass, dented, on a stick. It's pointed at the end of the street, where the Wardens come from.", choices: [
      { say: "Turn it on the Tower.", to: "tower" }, CLOSE ] },
      tower: { say: "Windows. A great many, all lit, all the same yellow. In one a woman's doing her hair. In the next one up a woman's doing her hair. You take your eye away and wipe the glass, and look again, and somebody's drawn the curtain.", choices: [ CLOSE ] } } },
    "thing-gal-graves": { name: "The ones nobody fetched", start: "hi", nodes: { hi: { say: "Low heaps, a board at the head of each. Some have a hat on, some have boots. 'Ott.' 'A singer.' 'Tuesday.' 'Tuesday.' 'Tuesday.' On every Tuesday there's a fresh marigold.", when: [
      ["duelToldDay", "Low heaps, a board at each. The new one's by the wall that gets the sun. ENEKO. She's done a lovely E."],
      ["duelDudDay", "Low heaps, a board at each. On the new one there's an egg, and nobody's touched it, not even the birds."],
    ], choices: [ CLOSE ] } } },
    "thing-gal-cage": { name: "The book in the cage", start: "hi", nodes: { hi: { say: "Open, upside down to you, through the bars. Figures so small and even they look like stitching. In the margin of some lines, one word, smaller still: 'misfire.' 'Misfire.' There are more of those than Unax would like.", choices: [ CLOSE ] } } },
    "thing-gal-door": { name: "A door nobody will paint", start: "hi", nodes: { hi: { say: "The boards on the stair side are clean. On this side they're black, up to about your waist. There are marks in the black. Small ones, and close together. Someone's oiled the hinge.", choices: [ CLOSE ] } } },
  }, { "keeper-gallery": boss, "keeper-gallery-guard": guard,
    "keeper-gallery-wash": { hollow: "You're standing very still. I had to look twice.", cruel: "I know your work. I'd know it anywhere. You take your time.", kind: "You came in with your hat off. Nobody does.", shaken: "Sit. It's only the cold. It's mostly only the cold." },
    "keeper-gallery-left": { hungry: "Whatever you've come for, you haven't left it here.", kind: "You've the look of somebody who brings things back.", shaken: "Have you lost something? You've got your hands out as if you had." },
    "keeper-gallery-bar": { shaken: "Water. Here. In the big one.", hollow: "You've been in the lane already, then. I'll get you the big one.", cruel: "You pay first." },
    "keeper-gallery-olin": { shaken: "You're all of a shake. Hold the ball. Go on, both arms. There.", cruel: "Not in here. Whatever that is, you leave it at the top of the stair." } });

  const V = ["keeper-gallery", "Vesk"], GAN = ["keeper-gallery-guard", "Ganix"], SOR = ["keeper-gallery-night", "Sorne"], UNA = ["keeper-gallery-smith", "Unax"], ZUR = ["keeper-gallery-loader", "Zurin"], ENE = ["keeper-gallery-eneko", "Eneko"], OYA = ["keeper-gallery-oyan", "Oyan"], KAT = ["keeper-gallery-book", "Katalin"], GAR = ["keeper-gallery-left", "Garbi"], ARA = ["keeper-gallery-wash", "Arantza"], OLI = ["keeper-gallery-olin", "Olin"], WID = ["keeper-gallery-widow", "A woman"], GEN = ["keeper-gallery-gent", "A gentleman"];
  const DRINK = ["galStoolA", "A man at the bar"], CROWD = ["galRowB", "A woman on the stand"], CROWD2 = ["galRowA", "The man beside her"], BARM = ["keeper-gallery-bar", "Mattin"];
  window.Tale.add({
    things: [
      { key: "thing-gal-slate", at: [-157.05, G + 1.5, -223.4], name: "read the slate", busy: ["galSlate"] },
      { key: "thing-gal-cage", at: [-156.0, G + 1.15, -227.4], name: "read the book through the bars" },
      { key: "thing-gal-tray", at: [-162.0, G + 0.8, -225.6], name: "look at the loader's table" },
      { key: "thing-gal-tags", at: [-157.35, G + 1.4, -218.6], name: "read the papers", busy: ["galTags"] },
      { key: "thing-gal-rings", at: [-146.9, G + 1.0, -218.4], name: "look at the rings" },
      { key: "thing-gal-letter", at: [-161.83, F1 + 0.8, -225.68], name: "read the letter", busy: ["galDesk", "galOffer"] },
      { key: "thing-gal-ledger", at: [-162.7, F1 + 0.8, -225.6], name: "read the house book", busy: ["galDesk", "galOffer"] },
      { key: "thing-gal-hens", at: [-153.3, F1 + 0.75, -228.6], name: "look at the drawings" },
      { key: "thing-gal-knot", at: [-155.8, F1 + 1.09, -225.97], name: "look at the hole" }, { key: "thing-gal-knot", at: [-155.9, F1 + 1.09, -225.97], name: "look at the hole" },
      { key: "thing-gal-bell", at: [-169.45, F1 + 1.4, -237.44], name: "look at the bell" },
      { key: "thing-gal-glass", at: [-144.9, F2 + 1.23, -221.69], name: "look through the glass", busy: ["galGlass"] },
      { key: "thing-gal-door", at: [-152.0, F2 + 0.7, -220.95], name: "look at the door" },
      { key: "thing-gal-wall", at: [-161.4, C + 1.3, -226.3], name: "look at the painting", busy: ["galWall"] },
      { key: "thing-gal-ball", at: [-159.95, C + 0.6, -222.75], name: "look at the ball", busy: ["galBall"] },
      { key: "thing-gal-yokes", at: [-161.3, C + 0.6, -225.45], name: "look at the yokes" },
      { key: "thing-gal-ring", at: [-190.0, 1.4, -238.6], name: "look up at the ring" }, { key: "thing-gal-ring", at: [-190.0, 1.4, -261.4], name: "look up at the ring" },
      { key: "thing-gal-graves", at: [-156.7, 0.6, -209.4], name: "read the boards" }, { key: "thing-gal-graves", at: [-153.3, 0.6, -209.4], name: "read the boards" },
    ],
    heard: [
      { id: "gal-coat", who: [OYA, OLI], if: "duelBallDay", lines: [[0, "Like this?"], [1, "Lower. From the hip. You're not opening a door."], [0, "It hurts."], [1, "It's supposed to hurt! It's instead of dying!"]] },
      { id: "gal-bird", who: [ENE, ZUR], if: "duelBallDay", lines: [[0, "What's that?"], [1, "That's a ladder, Eneko."], [0, "It's got all the rungs on!"]] },
      { id: "gal-lamp", who: [ZUR, ARA], if: "duelToldDay", lines: [[1, "You can go up, if you want. I'll sit with him."], [0, "He doesn't like the dark. He can't see in it."], [1, "Then we'll leave the lamp."]] },
      { id: "gal-supper", who: [ZUR, ENE], unless: SET, lines: [[0, "Eat it."], [1, "I am eating it."], [0, "That's the candle, Eneko."], [1, "... It's a very good candle."]] },
      { id: "gal-wall", who: [ENE, ZUR], unless: SET, lines: [[1, "If it clicks. If his clicks. You run at him."], [0, "Why would it click?"], [1, "They do sometimes. You just run."], [0, "I was going to run at him anyway. I thought I'd shake his hand."]] },
      { id: "gal-boots", who: [WID, GAR], unless: "bootsGiven", lines: [[0, "Brown. Red on the left."], [1, "And have you a name for me?"], [0, "... I'll come back tomorrow."], [1, "I'll be here, love."]] },
      { id: "gal-ring", who: [V, GEN], unless: SET, set: "ringLetter", lines: [[1, "My men could have it down by Friday. You'd hardly know."], [0, "I'd know."], [1, "It's a stone with a hole in it."], [0, "So's my roof. I'll write to you."]] },
      { id: "gal-clicks", who: [UNA, ZUR], unless: SET, set: "dudHint", lines: [[0, "Two clicks on Tuesday!"], [1, "I heard you."], [0, "WHAT?"], [1, "I said I heard you, Unax."]] },
      { id: "gal-sweet", who: [GAN, SOR], lines: [[0, "He was by again. Your Warden."], [1, "He's not my Warden."], [0, "He asked if we'd seen anything suspicious. He'd a flower."], [1, "... What sort of flower?"]] },
      { id: "gal-stand", who: [CROWD, CROWD2], lines: [[0, "I can't look."], [1, "You say that every night."], [0, "Tell me when it's over."], [1, "It's not started. That's Olin's broom."]] },
      { id: "gal-water", who: [DRINK, BARM], lines: [[0, "Biggest you've got."], [1, "You're not fighting."], [0, "I know. I just want to know what it tastes like."], [1, "... Tastes better if you're fighting."]] },
      { id: "gal-stove", who: [UNA, ARA], lines: [[1, "Was it a good one, tonight?"], [0, "Carbine, then rifle, then rifle."], [1, "I meant were they frightened."], [0, "You'd know that better than me. I only get the first half."]] },
      { id: "gal-odds", who: [KAT, OYA], unless: SET, lines: [[0, "You've had your heels done."], [1, "They were letting in."], [0, "I've moved you to evens."], [1, "Is that good?"], [0, "It is for me."]] },
    ],
    dawns: { duelDud: DONE[0], duelTold: DONE[1], duelBall: DONE[2], bootsGiven: "bootsGivenDay" },
  });

  // ---- what the town makes of it (regard.js). What was settled in the
  // house is known in the house and talked of at the bar; who kept quiet
  // about the pin, and who told, is known only to whoever hears it from you
  if (window.Regard) {
    window.Regard.add({
      circles: { gallery: { name: "the gallery" } },
      links: [["gallery", "crews", 5], ["crews", "gallery", 6], ["gallery", "street", 7], ["street", "gallery", 9], ["gallery", "inn", 8], ["inn", "gallery", 12]],
      people: { "keeper-gallery*": "gallery", "keeper-gallery-widow": "street", "keeper-gallery-crowd": "street", "keeper-gallery-gent": null },
      deeds: {
        courtball: { flag: DONE[2], from: ["gallery"], minds: { gallery: 3, street: 1.5, inn: 1, crews: 0.5 } },
        dudquiet: { flag: DONE[0], from: [], quiet: true, minds: { gallery: 1 }, out: { gallery: -4, street: -1.5, inn: -1, crews: -1 } },
        dudtold: { flag: DONE[1], from: [], quiet: true, minds: { gallery: 1 }, out: { gallery: -2, street: -1, inn: -0.5 } },
        boots: { flag: "bootsGivenDay", from: ["gallery"], minds: { gallery: 1, street: 1 } },
      },
      news: {
        courtball: {
          gallery: "You're the one who asked for the ball. I've not had a night like it, and I've had all the other kind.", street: "Is it true about the coats? A man went by in his shirt this morning, singing. He said it was your idea.",
          inn: "There were two dozen in here last night with no coats on, and every one of them happy. I'm told I've you to thank for the draught.", crews: "You did a night at the gallery with nobody carried out. Vesk's still adding it up.",
        },
        "dudquiet!": { gallery: "It wasn't a bad batch, then. Oyan's gun. You knew that, and you sat up there with the rest of us.", street: "That nice man with the hens. They say somebody knew his gun was wrong and never said.", inn: "I heard about the pin. I'd have liked to hear about it from you, and sooner.", crews: "A filed pin's a filed pin. You don't watch it and say nothing. We've rules, down here. About two." },
        "dudtold!": { gallery: "So it was you went to Vesk. It was the right thing. I'd not say it to his sister.", street: "That boy who couldn't see. It was you had the other one's gun put right, wasn't it?", inn: "They say you did the honest thing at the gallery, and that it cost a lad. I don't know what I'd have done. I've been wiping this same cup and thinking." },
        boots: { gallery: "She went down the middle of the road in those boots. We all stood in the door and watched her. You did that.", street: "There's a woman on this street in a dead man's boots, holding her head up. They say you fetched them for her." },
        raid: { gallery: "The Wardens had the inn's cellar out on the street. I hear you showed them the stair. There's no cellar here. Nobody's to tell you there is." },
        hurt: { gallery: "You hit {who}, in the street, for nothing. Here you'd have had to put your name on the slate first." },
        killed: { gallery: "{who} is dead. That wasn't on any slate." },
      },
      said: {
        courtball: "That you emptied the gallery of coats. There's a man over there who's bought his own back twice.", boots: "That a widow's got her husband's boots, and that it was you who asked for them.",
        dudquiet: "That there was a filed pin at the gallery, and that you knew.", dudtold: "That you had a gun put right, at the gallery, and that it went off.",
      },
      mine: { courtball: "I had two men settle it with a ball, at the gallery.", dudquiet: "A man's gun clicked at the gallery. I knew it would.", dudtold: "I told Vesk a gun had been filed. It wasn't filed the next night.", boots: "I fetched a woman her husband's boots." },
    });
    const D = window.Regard.DEEDS;
    for (const [id, v] of [["hurt", -0.5], ["killed", -2], ["killedwarden", 1], ["raid", -1.5]]) D[id].minds = { ...D[id].minds, gallery: v };
    window.Regard.SHUTS.gallery = "You're not on the slate, and you're not on the stand. Mind the step going down.";
  }
})();
