// The healer's house on the south quay (tools/tower-healer.py): its rooms,
// its people with their days (house.js), what they say (talk.js) and what
// there is to look at and overhear (tale.js).
//
// Its stories. **Tamsin**, in the quiet room at the top, came down the
// stair without a mark on her to see little Bet take her first steps. Bet,
// who goes by Bette, is past fifty and sits under the arcade most evenings
// with a letter. Out of the Tower Tamsin's years are finding her. Fetch
// Bette (tamsinBette), tell the Hall's clerk (tamsinHall), or tell Tamsin
// herself (tamsinTold); the next morning shows which (`...Day`, tale.js).
// **The roll of births** upstairs has the wrong ages in it, on purpose: a
// child the Hall thinks is three is not a child of seven who can be called.
// Warn Maelis of the slip in it (rollSafe) or tell the clerk (rollTold).
//
// The names on the oldest drawers are Nahuatl: iztauhyatl (a wormwood),
// yauhtli (a marigold, burnt for its smell), cihuapahtli ("women's
// medicine", for births); tonalli is the warmth and lot a person is lent,
// which a fright can knock out of them, and which was looked for in the
// face's reflection in water. The bees are Yucatec Maya's xunan kab, "lady
// bee", which have no sting.
(() => {
  const G = 0.15, F1 = 4.35, F2 = 7.85, L1 = 2.25, L2 = 6.1; // the floors, the stair's landings (m)
  const N = {
    // the way in from the gate and the bridge, the arcade, the garden's back way
    gate: [1, 0, 164.2], arcW: [5.4, 0, 164.2], arc: [9.8, 0, 164.1], arcM: [13.6, 0, 164.1], arcE: [18.6, 0, 164.1], step: [9.75, 0.1, 162.8],
    back: [5.2, 0, 149.75], backM: [8.7, 0, 150.4], lane: [11.7, 0, 150.55], beds: [13.0, 0.05, 150.6], bees: [17.6, 0.05, 150.6], pots: [13.0, 0.05, 151.5],
    // the dispensary
    in: [9.75, G, 161.2], mid: [10.6, G, 159.5], fire: [7.15, G, 159.5], fireDoor: [9.5, G, 158.9], east: [12.45, G, 159.9], bowl: [12.5, G, 158.4], end: [12.5, G, 157.1], behind: [11.4, G, 156.9],
    // the still-room, the surgery, the stair's foot
    stillDoor: [12.85, G, 156.5], still: [12.8, G, 155.0], stillM: [10.6, G, 153.9], stillW: [8.0, G, 154.1], gardenDoor: [13.0, G, 153.3],
    surgDoor: [12.95, G, 159.95], surg: [14.45, G, 159.95], surgS: [15.3, G, 158.6], surgN: [15.0, G, 160.7],
    stairDoor: [13.1, G, 156.6], hall: [14.4, G, 156.6], hallE: [15.15, G, 156.7], foot: [14.5, G, 154.72], up1: [18.2, L1, 154.72], half1: [19.2, L1, 154.72], half1b: [19.2, L1, 153.38], down1: [18.0, L1, 153.38],
    // the first floor
    top1: [14.45, F1, 153.38], foot2: [14.45, F1, 154.72], hall1: [14.4, F1, 156.4], wardDoor: [16.75, F1, 156.6], ward: [16.75, F1, 158.4], aisleE: [16.2, F1, 160.1], aisleM: [12.0, F1, 160.1], aisleW: [9.0, F1, 160.1],
    nurse: [18.3, F1, 160.2], northE: [18.3, F1, 162.7], northM: [12.0, F1, 162.7], northW: [9.2, F1, 162.7], birthOut: [8.8, F1, 158.1], birthDoor: [7.55, F1, 158.0], birth: [7.55, F1, 156.5], bath: [12.9, F1, 156.3],
    // the second
    up2: [17.6, L2, 154.72], half2: [18.5, L2, 154.72], half2b: [18.5, L2, 153.38], down2: [17.5, L2, 153.38], top2: [14.45, F2, 153.38], hall2: [14.5, F2, 156.4], corr2: [11.45, F2, 156.45], loft: [14.75, F2, 158.4], loftM: [14.75, F2, 161.3], loftN: [14.9, F2, 164.4], rail: [15.4, F2, 165.0],
    maelis: [11.35, F2, 158.3], maelisM: [10.6, F2, 160.6], maelisN: [9.6, F2, 163.2], quiet: [9.4, F2, 156.2], quietM: [8.6, F2, 155.2], sitters: [11.6, F2, 154.6],
  };
  const WAYS = [
    ["bridge", "gate"], ["gate", "road"], ["gate", "arcW"], ["arcW", "arc"], ["arc", "arcM"], ["arcM", "arcE"], ["arc", "step"], ["step", "in", "front"],
    ["road", "back"], ["back", "backM"], ["backM", "lane"], ["lane", "beds", "gate"], ["beds", "bees"], ["beds", "pots"], ["pots", "gardenDoor", "garden"], ["gardenDoor", "still"],
    ["in", "mid"], ["mid", "fireDoor"], ["fireDoor", "fire"], ["mid", "east"], ["east", "bowl"], ["bowl", "end"], ["end", "behind"], ["end", "stillDoor"], ["stillDoor", "still", "still"], ["still", "stillM"], ["stillM", "stillW"],
    ["east", "surgDoor"], ["surgDoor", "surg", "surgery"], ["surg", "surgS"], ["surg", "surgN"], ["surgS", "hallE", "theatre"], ["hallE", "hall"], ["end", "stairDoor"], ["stairDoor", "hall", "stairs"],
    ["hall", "foot"], ["foot", "up1"], ["up1", "half1"], ["half1", "half1b"], ["half1b", "down1"], ["down1", "top1"], ["top1", "foot2"], ["foot2", "hall1"],
    ["hall1", "wardDoor"], ["wardDoor", "ward", "ward"], ["ward", "aisleE"], ["aisleE", "aisleM"], ["aisleM", "aisleW"], ["aisleE", "nurse"], ["nurse", "northE"], ["northE", "northM"], ["northM", "aisleM"], ["northM", "northW"],
    ["aisleW", "birthOut"], ["birthOut", "birthDoor"], ["birthDoor", "birth", "birth"], ["hall1", "bath", "bath"],
    ["foot2", "up2"], ["up2", "half2"], ["half2", "half2b"], ["half2b", "down2"], ["down2", "top2"], ["top2", "hall2"], ["hall2", "corr2"], ["hall2", "loft", "loft"], ["loft", "loftM"], ["loftM", "loftN"], ["loftN", "rail"],
    ["corr2", "maelis", "maelis"], ["maelis", "maelisM"], ["maelisM", "maelisN"], ["corr2", "quiet", "quiet"], ["quiet", "quietM"], ["corr2", "sitters", "sitters"],
  ];
  const N_ = -Math.PI, S_ = 0, E_ = -Math.PI / 2, W_ = Math.PI / 2; // facing +z, -z, +x, -x
  const SPOTS = {
    // under the arcade
    arc1: ["arcW", 6.6, 0.03, 162.86, N_, "sit"], arc2: ["arcM", 12.05, 0.03, 162.86, N_, "sit"], arc3: ["arcM", 12.85, 0.03, 162.86, N_, "sit"], arc4: ["arcE", 18.3, 0.03, 162.86, N_, "sit"],
    hands: ["arcM", 14.2, 0.03, 163.2, S_, "touch"], quayside: ["arcM", 15.0, 0.02, 164.9, N_, "stand"],
    // the dispensary
    keep: ["behind", 9.9, G, 156.95, N_, "stand"], mix: ["behind", 8.6, G, 156.95, N_, "grind"], counter: ["mid", 10.3, G, 158.65, S_, "stand"],
    wait1: ["in", 6.45, G, 161.4, S_, "sit"], wait2: ["in", 7.4, G, 161.4, S_, "sit"], settleA: ["in", 8.05, G, 160.05, S_, "sit"], settleB: ["in", 8.65, G, 160.05, S_, "sit"], warm: ["fire", 7.0, G, 159.3, W_, "warm"], stool1: ["east", 12.95, G, 161.5, S_, "sit"],
    // the still-room, the surgery, the garden
    still1: ["stillW", 7.75, G, 154.2, S_, "tend"], grind: ["stillM", 8.8, G, 154.15, N_, "grind"], table: ["surgS", 16.3, G, 159.1, N_, "tend"], limbs: ["surgS", 18.2, G, 158.35, S_, "look"], patient: ["surgN", 15.75, G, 160.95, S_, "sit"],
    weed: ["bees", 15.0, 0.05, 150.3, S_, "tend"], bees: ["bees", 18.4, 0.05, 150.9, N_, "tend"], pots: ["bees", 16.9, 0.05, 150.7, E_, "stand"], bench: ["bees", 20.3, 0.05, 151.6, S_, "sit"],
    // the ward
    bed1: ["northW", 8.4, F1, 165.48, S_, "lie"], bed2: ["northM", 10.6, F1, 165.48, S_, "lie"], bed3: ["northM", 12.95, F1, 165.48, S_, "lie"], bed4: ["northE", 15.3, F1, 165.48, S_, "lie"], bed5: ["northE", 17.5, F1, 165.48, S_, "lie"],
    bed6: ["aisleW", 9.9, F1, 157.52, N_, "lie"], bed7: ["aisleM", 12.1, F1, 157.52, N_, "lie"], bed8: ["aisleE", 14.4, F1, 157.52, N_, "lie"],
    round1: ["northM", 11.55, F1, 163.2, W_, "stand"], round2: ["aisleM", 11.0, F1, 159.6, S_, "stand"], nursedesk: ["nurse", 16.5, F1, 162.1, S_, "sit"], roll: ["aisleE", 15.4, F1, 160.7, N_, "sit"],
    leg: ["aisleW", 7.15, F1, 160.45, S_, "legup"], game: ["birthOut", 8.0, F1, 158.75, N_, "sit"], sheets: ["northM", 13.9, F1, 163.4, E_, "stand"],
    // the lying-in room, the bath
    knots: ["birth", 6.7, F1, 156.2, W_, "look"], tub: ["bath", 11.7, F1, 154.9, W_, "stand"],
    // the top of the house
    dry: ["loftM", 16.4, F2, 163.05, S_, "tend"], hang: ["loft", 16.9, F2, 159.2, S_, "touch"], balcony: ["rail", 15.4, F2, 165.0, N_, "stand"],
    bedM: ["maelisN", 11.3, F2, 165.48, S_, "lie"], write: ["maelisN", 7.9, F2, 164.2, N_, "sit"], supper: ["maelisM", 9.8, F2, 159.3, W_, "sit"],
    cot1: ["sitters", 10.95, F2, 152.72, N_, "lie"], cot2: ["sitters", 13.05, F2, 152.72, N_, "lie"],
    bedQ: ["quietM", 6.6, F2, 157.26, S_, "lie"], quietC: ["quietM", 9.35, F2, 154.4, W_, "sit"], quietV: ["quietM", 7.75, F2, 153.85, E_, "sit"], quietS: ["quiet", 8.7, F2, 156.0, S_, "stand"], quietW: ["quietM", 8.5, F2, 153.2, S_, "stand"],
  };
  const AWAY = [[0, "goneS"]];
  const CAST = [
    { name: "keeper-healer", form: 1, outfit: "chiton", dye: "linen", trim: "green", day: [[1, "bedM"], [5.6, "write"], [6.3, "keep"], [11, "round1"], [11.8, "keep"], [13.2, "bees"], [14.2, "keep"], [17, "table"], [18, "keep"], [20, "supper"], [20.6, "quietS"], [21.1, "keep"]],
      turns: [["tamsinHallDay", [[1.5, "bedM"], [5.6, "keep"], [11, "round1"], [11.8, "keep"], [17, "table"], [18, "keep"], [21, "hands"], [21.8, "keep"]]]] },
    { name: "keeper-healer-teo", form: 0, outfit: "peasant", dye: "green", trim: "linen", day: [[0, "cot1"], [6, "still1"], [8, "mix"], [10.8, "weed"], [12.6, "dry"], [15, "grind"], [17, "mix"], [18.2, "hang"], [19.3, "settleB"], [21.3, "still1"], [22.6, "cot1"]] },
    { name: "keeper-healer-sitter", form: 0, outfit: "druid", dye: "woad", trim: "black", day: [[0.8, "settleA"], [5.7, "nursedesk"], [7.6, "cot2"], [16, "arc4"], [18, "bench"], [19.2, "settleA"], [21, "nursedesk"]] },
    { name: "keeper-healer-maid", form: 1, outfit: "peasant", dye: "linen", trim: "woad", prop: "washing", day: [[0, "goneS"], [6.4, "sheets"], [9, "balcony"], [11, "tub"], [14, "round2"], [16, "balcony"], [18, "goneS"]] },
    { name: "keeper-healer-quiet", form: 1, outfit: "chiton", dye: "murrey", trim: "weld", day: [[0, "bedQ"], [7, "quietC"], [12, "quietW"], [13.5, "quietC"], [22.5, "bedQ"]],
      turns: [["tamsinHallDay", AWAY], ["tamsinBetteDay", [[0, "bedQ"], [6.5, "quietC"], [23, "bedQ"]]], ["tamsinToldDay", [[0, "bedQ"], [7, "supper"], [9, "bench"], [12, "balcony"], [15, "hands"], [16, "quayside"], [18.6, "arc3"], [22, "bedQ"]]]] },
    // (Bet: her letter's great-granddaughter; her days are spent at home, street.js's st-letter)
    { name: "keeper-healer-bette", form: 1, outfit: "peasant", dye: "madder", trim: "linen", prop: { kind: "loaf", at: ["stand"] }, day: [[0, "goneS"], [5.6, "arc2"], [7.4, "goneS"], [18.8, "arc2"], [22.3, "goneS"]],
      turns: [["tamsinBetteDay", [[0, "goneS"], [5.8, "quietV"], [7.8, "goneS"], [19, "quietV"], [22.8, "goneS"]]]] },
    { name: "keeper-healer-leg", form: 0, outfit: "peasant", dye: "russet", trim: "black", day: [[0, "bed3"], [7.6, "leg"], [22, "bed3"]] },
    { name: "keeper-healer-awake", form: 0, outfit: "nomad", dye: "black", trim: "madder", day: [[0, "warm"], [2, "wait2"], [5, "arc1"], [7, "bed4"], [15.5, "hands"], [17.5, "game"], [21.6, "settleB"]] },
    { name: "keeper-healer-birth", form: 1, outfit: "chiton", dye: "weld", trim: "madder", day: [[0, "gone"], [9.2, "wait1"], [11.4, "knots"], [13, "bench"], [15, "gone"]],
      turns: [["rollToldDay", [[0, "gone"]]]] },
    { name: "keeper-healer-clerk", seed: 41607, form: 0, outfit: "chiton", dye: "black", trim: "weld", day: [[0, "goneS"], [14.6, "counter"], [15.4, "knots"], [16.4, "roll"], [17.8, "counter"], [18.3, "goneS"]] },
    // those who come and go: a quay hand, a cough, a Warden to be sewn up; at
    // night the ones who only want the light; and three who lie abed
    { day: [[7.6, "wait2"], [9, "patient"], [10, "goneE"]], dye: "russet", outfit: "peasant" },
    { day: [[8.4, "stool1"], [10.6, "counter"], [11.2, "gone"], [16.6, "stool1"], [18.6, "gone"]], outfit: "druid" },
    { name: "keeper-healer-warden", form: 0, outfit: "peasant", dye: "madder", trim: "black", kit: "light", day: [[0, "goneE"], [15.8, "wait1"], [17, "patient"], [18.2, "goneE"]] },
    { name: "keeper-healer-light", form: 1, outfit: "nomad", dye: "woad", trim: "linen", day: [[0, "wait1"], [4.6, "gone"], [22.4, "wait1"]] },
    { day: [[4.2, "goneE"], [23.4, "stool1"]], outfit: "peasant", dye: "black" },
    { day: [[0, "bed1"], [10, "arc4"], [12, "bed1"]], dye: "linen" },
    { day: [[0, "bed6"], [13, "roll"], [14.6, "bed6"]], dye: "linen", outfit: "chiton" },
    { day: [[8, "limbs"], [10, "goneE"], [13, "limbs"], [14.4, "goneE"]], outfit: "nomad", dye: "weld" },
  ];
  // hands at work, on the wall, held out to the fire; a leg out straight
  const POSES = {
    grind: (set, arm, t, i) => { arm("right", 46 + 7 * Math.sin(t * 4 + i), 2, 58 + 8 * Math.cos(t * 4 + i)); arm("left", 40, 12, 66); set("torso", 1, 10); },
    tend: (set, arm, t, i) => { arm("right", 48 + 8 * Math.sin(t * 1.3 + i), 6 + 5 * Math.sin(t * 0.7 + i), 40); arm("left", 44 + 6 * Math.sin(t * 1.1 + i * 2), 8, 46); set("torso", 1, 14); },
    look: (set, arm) => { arm("right", 34, 6, 96); arm("left", 26, -4, 88); },
    touch: (set, arm, t, i) => { arm("right", 92 + 4 * Math.sin(t * 0.4 + i), 4, 22); arm("left", 4, 5, 10); },
    warm: (set, arm) => { for (const side of ["left", "right"]) arm(side, 52, 6, 30); },
    legup: (set, arm, t, i, chair) => { const lift = chair(); set("right-leg", 0, 74); set("right-knee", 0, 6); arm("left", 24, 12, 60); arm("right", 30 + 10 * Math.max(0, Math.sin(t * 0.5)), 8, 62); return lift; },
  };
  // Whether feet `p` (m) are in the house, its arcade and its garden with it
  const inside = (p) => p[1] > -1 && p[1] < 13 && p[0] > 5 && p[0] < 21 && ((p[2] > 152.1 && p[2] < 166.6) || (p[0] > 12.4 && p[2] > 148.6 && p[2] <= 152.1));
  if (window.House) window.House.add({ id: "healer", needs: "healer-wait", doors: "door-healer-", leaves: { front: ["front-half"] }, inside, nodes: N, ways: WAYS, spots: SPOTS, cast: CAST, poses: POSES, beds: { healerCot: "bed5" } });

  const BYE = window.Talk.BYE, CLOSE = { say: "Leave it.", end: true };
  const SETTLED = ["tamsinBette", "tamsinHall", "tamsinTold"], ROLL = ["rollSafe", "rollTold"];
  const remark = window.Talk.REMARKS["keeper-healer"];
  window.Talk.add({
    "keeper-healer": {
      name: "Sister Maelis, the healer",
      start: "hi",
      nodes: {
        hi: { say: "Bandages, salves, a clean needle. Sit down if you're bleeding. Stand if you're not, the benches are for people who are.", when: [
          ["tamsinHallDay", "There's a bed free on the top floor. They came before it was light, and they were very kind to her. If you're bleeding, sit. If you're not, I'm busy."],
          ["rollToldDay", "Three mothers didn't come this morning. They've heard the roll's been read properly. So they'll have them at home, in the dark, with a neighbour and a kettle. What do you want?"],
          ["tamsinBetteDay", "Listen. ... That's them. Laughing, up there, since six. I've not heard anyone laugh on that floor in eleven years. Sit down if you're bleeding."],
          ["tamsinToldDay", "She had breakfast at my table and asked me the price of eggs, and I told her, and she cried, and then she had two. Sit down if you're bleeding."],
        ], choices: [
          { say: "Isaura's parcel came here by mistake.", to: "parcel", if: "parcelAsked", unless: "parcelGot" },
          { say: "I can't get up.", to: "carried", if: "bodyDown", send: "board 1 stitch" },
          { say: "Sew me up.", to: "sew", if: "bodyHurt", send: "board 1 stitch", calm: 0.15 },
          { say: "I need a bed, and mending.", to: "cot", unless: ["healerCot", "bodyDown"], set: "healerCot" },
          { say: "I can't stop shaking.", to: "tea", if: "mindShaken", calm: 0.5, give: "tea" },
          { say: "Who's in the quiet room?", to: "quiet", if: "healQuiet", unless: SETTLED },
          { say: "The roll of births. There's a mistake in it.", to: "roll", if: "rollSlip", unless: ROLL },
          { say: "Can I help with anything?", to: "help", if: "mindKind", calm: 0.3 },
          { say: "Tell me about this house.", to: "house" },
          { say: "Do many come down hurt?", to: "hurt" },
          BYE ] },
        parcel: { say: "The bundle by the door? I wondered whose it was. Take it, it's been in my way all morning. And tell Isaura her carter drinks.", choices: [ BYE ] },
        sew: { say: "Hold still. Look at the caiman, everyone looks at the caiman. ... There. It'll hold. It won't grow back what's gone, and it won't knit a bone. For that you lie down in my ward till morning and do as you're told.", choices: [
          { say: "Then I'll lie down.", to: "cot", unless: "healerCot", set: "healerCot" },
          { say: "Whose is the caiman?", to: "caiman" },
          BYE ] },
        carried: { say: "No, I can see that. Teo! Take the feet. Don't look at it, look at me. ... You're heavier than you look. They always are. Drink this, and count the drawers for me.", choices: [
          { say: "One. Two. Three...", go: "carried" } ] },
        cot: { say: "The end bed, by the linen press. Up the stair, first floor, turn in at the ward. It's yours till morning. You'll sleep, I put something in the water. You'll wake whole, or as whole as I do. You'll keep the scars. I don't do those.", choices: [
          { say: "What do I owe you?", to: "owe" },
          BYE ] },
        owe: { say: "When you're mended, there's paint in a dish by the door. You put your hand on my wall. That's the price, it's always been the price. It's so the next one through can see how many of us walked out.", choices: [ BYE ] },
        caiman: { say: "My teacher's, and her teacher's. It hangs over the door so that when you're lying here thinking you're in trouble, you can look up and see what trouble looks like.", choices: [ BYE ] },
        house: { say: "It's older than the arcade, and the arcade's older than the gate. There's always been a healer in it. I'm the forty-somethingth. We stopped counting when the wall fell down with the names on.", choices: [
          { say: "Why across the canal from everyone?", to: "canal" },
          { say: "Whose writing is on the old drawers?", to: "drawers" },
          { say: "What's the bowl of water for?", to: "bowl" },
          { say: "Something else.", to: "hi" } ] },
        canal: { say: "Closer to the Tower. When they come down, this is the first door with a light in it. I'd rather they found me than the canal.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        drawers: { say: "Nobody's. That's the counting they did before there was counting. The names came down mouth to ear. Iztauhyatl, that's the bitter one, for the belly. Yauhtli, the one that smells of aniseed, you burn it. Cihuapahtli is for births. I say them as they were said to me.", choices: [
          { say: "What language is it?", to: "tongue" },
          { say: "Something else.", to: "hi" } ] },
        tongue: { say: "I asked my teacher that. She said the plants had been called that since before anybody was here to be called anything, and it was only manners.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        bowl: { say: "You look in, and I look at you looking. If your face is dark in the water there's something gone out of you. Tonalli, she called it: the warmth you're lent when you're born. A bad fright knocks it out and it doesn't know the way home. Then you have to go back to where it fell, and call.", choices: [
          { say: "Does that work?", to: "works" },
          { say: "Something else.", to: "hi" } ] },
        works: { say: "I've stood in a stairwell at two in the morning shouting a grown man's name at the ninth step. He came down after and ate an egg. You tell me.", choices: [ { say: "Something else.", to: "hi" }, BYE ] },
        hurt: { say: "Hurt, yes. Bitten, cut, fallen. The ones that worry me come down without a mark and can't sleep. They say the halls up there go on longer than the Tower is wide.", set: "healQuiet", choices: [
          { say: "Do you believe them?", to: "believe" },
          { say: "Do you have one here now?", to: "quiet", unless: SETTLED },
          BYE ] },
        believe: { say: "I believe they believe it. Go carefully, and don't come back needing me.", choices: [ BYE ] },
        tea: { say: "That's not a wound I can bind. But I can make you tea. Drink it slowly, by the fire. ... Better? Fear's a fever. It breaks, if you let it.", choices: [ BYE ] },
        help: { say: "Roll those bandages, then. Tight, not too tight. ... There. You've good hands. Don't let the Tower have them.", choices: [
          { say: "Is there anyone who'd like company?", to: "quiet", unless: SETTLED },
          BYE ] },
        quiet: { say: "Tamsin. Top of the house. She came down on her own two feet with not a scratch on her, and asked me the way to a street that's been under the canal since my grandmother's time. She's come to see a baby walk. Go up and talk to her if you like. Don't correct her.", set: "healQuiet", choices: [
          { say: "How long has she got?", to: "long", if: "tamsinMet" },
          { say: "I know who the baby is.", to: "bet", if: "betKnown" },
          { say: "Why not send her back up?", to: "upagain" },
          BYE ] },
        long: { say: "I cut a lock of her hair every morning and pin it up, so I can't lie to myself. The first was brown. She's done forty years in eleven days. It isn't an illness. It's only a bill, coming in.", choices: [
          { say: "I know who the baby is.", to: "bet", if: "betKnown" },
          BYE ] },
        upagain: { say: "It'd stop. That's what they say. She'd sit down up there and it'd just stop, and she'd be thirty, and she'd be waiting to come and see a baby walk. The Hall's man would have her on the stair before I'd finished asking. So I'm not asking.", choices: [ BYE ] },
        bet: { say: "I know who the baby is. She's sat outside my door every evening for a week with her bad knees. I've looked at the one and I've gone up and looked at the other, and I've not said a word to either. I'm a coward. I can set a leg.", choices: [
          { say: "I'll bring her up to Tamsin.", to: "fetch", unless: SETTLED, set: "tamsinBette" },
          { say: "Tamsin should hear it first. From me.", to: "tell", unless: SETTLED },
          { say: "I need to think.", end: true } ] },
        fetch: { say: "Do that. Tell her there's a stair, and to take it slowly, and don't tell her anything else, because there isn't a way to say it. In the morning, when she's got her good shoes on. I'll sweep.", choices: [ BYE ] },
        tell: { say: "Then sit down when you say it. Not for her. For you.", choices: [ BYE ] },
        roll: { say: "There's no mistake in my roll.", choices: [
          { say: "Two years of entries, all in the same ink.", to: "ink" },
          { say: "Then I was wrong.", end: true } ] },
        ink: { say: "... Shut that door. The bell calls them at a certain age. It goes by the roll, because the Hall goes by the roll, and I keep the roll. So in my roll nobody's ever quite that age. They're two, and two, and then they're forty. I'll mix a paler ink. I'll do it tonight. And you've never been upstairs.", set: "rollSafe", choices: [
          { say: "I never went upstairs.", end: true } ] },
      },
    },
    "keeper-healer-teo": {
      name: "Teo, the apprentice",
      start: "hi",
      nodes: {
        hi: { say: "Careful, that's... no, it's all right, that one's only mint. Sister's better if you're hurt. I'm better if you're a plant.", when: [
          ["tamsinHallDay", "They took the red shoes too. I'd cleaned them. I'd done the little gold bits with a feather."],
          ["tamsinBetteDay", "She asked me for a pan and a spoon, the old lady did, and she's teaching the other old lady a clapping song. Only it's the wrong way round. Which is which. I had to go and stand in the garden."],
        ], choices: [
          { say: "Learning the trade?", to: "trade" },
          { say: "What are you grinding?", to: "grind" },
          { say: "What's in the logs in the garden?", to: "bees" },
          { say: "Who's upstairs, at the top?", to: "top", unless: SETTLED },
          BYE ] },
        trade: { say: "Four years. I can name every drawer in that wall, left to right, in the dark. I can do a poultice with one hand. I can't... it's blood. I go over. I've gone over in front of a Warden. She says it wears off. She says her teacher fainted till she was fifty.", choices: [
          { say: "Is that true?", to: "true" },
          BYE ] },
        true: { say: "I asked Aurel. He said her teacher was six foot tall and pulled teeth for a hobby. So, no. But it was nice of her.", choices: [ BYE ] },
        grind: { say: "Yauhtli. Smell. That's it, everyone's face does that. We burn it in the ward at dusk. Sister says it's for the air. Aurel says it's so the ones who come down can tell which way is out.", choices: [ BYE ] },
        bees: { say: "Bees! No, they don't sting, they haven't got one. Xunan kab, that's what you call them, it means the lady. You have to say good morning. And you have to tell them if somebody in the house dies, or they'll go. We've had to tell them quite a lot. They've been very good about it.", choices: [ BYE ] },
        top: { say: "The lady who's waiting. She's nice. She asks me what year it is and I say it's the spring, and she says of course it is. She lets me do her hair. I'm not supposed to say about her hair.", set: "healQuiet", choices: [
          { say: "What about her hair?", to: "hair" },
          BYE ] },
        hair: { say: "It was brown when she came. It was brown last week. Don't tell Sister I said.", choices: [ BYE ] },
      },
    },
    "keeper-healer-sitter": {
      name: "Brother Aurel, who sits up",
      start: "hi",
      nodes: {
        hi: { say: "Can't sleep, or can't stay asleep? They're different. One's tea and the other's company.", when: [
          ["tamsinHallDay", "I carried her down the stair to them. She'd fallen asleep. She weighed nothing at all, and by the time I had to hand her over, she'd stopped weighing less."],
        ], choices: [
          { say: "Tea, please.", to: "tea", give: "tea", calm: 0.2 },
          { say: "Company.", to: "company", calm: 0.3 },
          { say: "I can't get up.", to: "carried", if: "bodyDown", send: "board 1 stitch" },
          { say: "Sew me up, if Maelis is asleep.", to: "sew", if: "bodyHurt", send: "board 1 stitch" },
          { say: "Is there a bed?", to: "cot", unless: ["healerCot", "bodyDown"], set: "healerCot" },
          { say: "Who sits up with the one at the top?", to: "top", unless: SETTLED },
          BYE ] },
        tea: { say: "It's mostly honey. The rest is something Teo won't tell me the name of, because he says I say it wrong. Mind, it's hot.", choices: [ { say: "Tell me something, while it cools.", to: "company" }, BYE ] },
        sew: { say: "I've a bigger hand than she has, and it'll show. Breathe out. ... Done. It's shut. Get a bed if you want it mended.", choices: [ { say: "Is there a bed?", to: "cot", unless: "healerCot", set: "healerCot" }, BYE ] },
        carried: { say: "Don't try. I've got you. I carried bigger than you down forty floors, and he sang. You needn't sing. Drink this. Look at the lamp.", choices: [
          { say: "...", go: "carried" } ] },
        cot: { say: "End of the row, first floor. I'm at the table with the lamp all night. If you wake and it's dark, and you can't tell where you are, listen for somebody turning a page. That's me. That means you're here.", choices: [ BYE ] },
        company: { say: "I climbed for eleven years. Got as far as a floor with a window, and there was a woman sat at it doing embroidery, and she said, is it still raining? And it was, so I said yes. And I came down again. That's all. It was the way she'd not looked up.", choices: [
          { say: "Would you go back?", to: "back" },
          { say: "Is that why you sit up?", to: "sit" },
          BYE ] },
        back: { say: "Every night, about three. Then somebody coughs and wants a drink of water, and by the time I've fetched it I've missed my chance.", choices: [ BYE ] },
        sit: { say: "The ones who come down wake at the same hour. All of them, however far up they got. Somebody ought to be there with a light on who isn't surprised.", choices: [ BYE ] },
        top: { say: "Me. She talks in her sleep. Lullabies, and she gets to the end and says, 'there, all gone,' and starts again. She told me the little one's name is Bet. There's a thousand Bets.", set: ["healQuiet", "betName"], choices: [ BYE ] },
      },
    },
    "keeper-healer-maid": {
      name: "Perrin, who does the sheets",
      start: "hi",
      nodes: { hi: { say: "Sixteen sheets a day, and I couldn't tell you a single face. I could tell you how they slept, though. Don't lean on that, it's clean.", when: [
        ["tamsinHallDay", "I've done the top room. You'd never know. That's the job, isn't it, you'd never know."],
      ], choices: [
        { say: "How do they sleep?", to: "how" },
        { say: "And the quiet room?", to: "quiet", unless: SETTLED },
        BYE ] },
        how: { say: "The hurt ones, in a knot. The ones off the high floors don't turn over. Not once. You lift the sheet off and it's got the shape of them in it, like a mould for a spoon.", choices: [ BYE ] },
        quiet: { say: "She makes it herself. Hospital corners, tight as a drum, the way my nan's nan did them. I've not seen those corners since I was a girl. I just stood there and looked at them.", set: "healQuiet", choices: [ BYE ] },
      },
    },
    "keeper-healer-quiet": {
      name: "A woman in good shoes",
      names: [["tamsinMet", "Tamsin"]],
      start: "hi",
      nodes: {
        hi: { say: "Oh! Come in, come in. Is it time? They said somebody would tell me when it was time. I'm Tamsin. I only came down for the afternoon.", when: [
          ["tamsinBetteDay", "Have you met my Bet? She's walking. Look at her. She came up all those stairs."],
          ["tamsinToldDay", "I went and stood on the quay and a boy asked if he could help me across. I'm older than the bridge. I let him, though. It was a very good crossing."],
          ["tamsinMet", "Hello again, dear. Is it time? I've got my shoes ready. I'd put them on, but my feet have swelled. It's the stairs."],
        ], set: "tamsinMet", choices: [
          { say: "Time for what?", to: "time", unless: SETTLED },
          { say: "How long have you been waiting?", to: "wait", unless: SETTLED },
          { say: "What's it like, up there?", to: "up" },
          { say: "Bet's grown up. She's fifty-three.", to: "told", if: "betKnown", unless: SETTLED },
          { say: "What will you do now?", to: "now", if: "tamsinToldDay" },
          { say: "How is she?", to: "she", if: "tamsinBetteDay" },
          { say: "I'll let you rest.", end: true } ] },
        time: { say: "Little Bet! My granddaughter's girl. She's been pulling herself up on the furniture, they wrote and said so. It'll be any day. I missed my own girl's, and I missed her girl's. You only get to see it the once. I said to the others, I'll just nip down, keep my seat.", set: "betName", choices: [
          { say: "When did they write?", to: "wrote" },
          { say: "Bet who?", to: "who" },
          { say: "I'll let you rest.", end: true } ] },
        wrote: { say: "Oh, just now. I'd hardly put it down. ... It'd gone a bit soft along the folds, I noticed. I must have been carrying it about.", choices: [ { say: "I'll let you rest.", end: true } ] },
        who: { say: "Bet, of Lantern Stairs. The house with the blue step. I asked the Sister to send word, and she said, 'I'll see to it,' and then she went and stood in the passage for a while. Is there something the matter with the street?", choices: [ { say: "I'll go and look.", end: true } ] },
        wait: { say: "Since this morning. Well. It's got dark a few times. Nobody tells you how dark it gets. You forget, with the lamps. It went dark and I shouted, and that nice man came and sat with me and read me the prices of fish.", choices: [ { say: "I'll let you rest.", end: true } ] },
        up: { say: "It's lovely. It's very... I've a window. There's music on, and there's always somebody just about to come in. I can't seem to think of a thing that happened. Isn't that funny? It was all so nice.", when: [
          ["tamsinToldDay", "It's a window, dear. It's a nice chair and a window, and you look at the lamps, and somebody says shall we have the fiddle again. I thought it was one evening. I think it was one evening."],
          ["tamsinBetteDay", "Bet asked me that. I told her about the window. And then I asked her what happened to her, and she's been telling me since Tuesday and she's only up to her wedding."],
        ], choices: [ { say: "I'll let you rest.", end: true } ] },
        told: { say: "Don't be silly, dear. She's eleven months. ... She's got a, she has a little... Fifty-three.", choices: [
          { say: "You've been gone a long time.", to: "gone" },
          { say: "I'm sorry. I was thinking of someone else.", end: true } ] },
        gone: { say: "I kept my seat. I said keep my seat, I'll just nip down. ... Did she walk? Did somebody see it?", set: "tamsinTold", choices: [
          { say: "Everybody saw it.", to: "saw" },
          { say: "I don't know. You could ask her.", to: "ask" } ] },
        saw: { say: "Good. That's all right, then. That's... would you open that curtain? No, the other way. Shut it. I don't think I want to look at it tonight.", choices: [ { say: "Good night, Tamsin.", end: true } ] },
        ask: { say: "I shouldn't like to bother her. She'll have her own things. Is she near? No, don't tell me. Let me have tonight. Shut that curtain, would you? I don't want to look at it.", choices: [ { say: "Good night, Tamsin.", end: true } ] },
        now: { say: "Get old, I should think. I'm rather good at it, I've done forty years in a fortnight. There's a woman sits on the bench downstairs of an evening. We don't talk much. She's got such a look of my mother. One of these days I'll ask her name.", choices: [
          { say: "Ask her soon.", to: "soon" },
          { say: "I'll let you rest.", end: true } ] },
        soon: { say: "I know who she is, dear. I'm only getting my nerve up.", choices: [ { say: "I'll let you rest.", end: true } ] },
        she: { say: "Tired. Bossy. She's got my hands. She's brought me a cushion, and she's told the Sister the soup wants salt, and she fell off a wall when she was nine, I never knew that. I'd have been so cross.", choices: [ { say: "I'll let you be.", end: true } ] },
      },
    },
    "keeper-healer-bette": {
      name: "A woman with a letter",
      names: [["betKnown", "Bette, of Lantern Stairs"]],
      start: "hi",
      nodes: {
        hi: { say: "I'm not ill, love, I'm only sitting. It's my knees, and it's the lamps. You get a good view of the lamps from here.", when: [
          ["tamsinBetteDay", "She held my hands and walked backwards. Round the bed, twice, and said, 'clever girl.' I'm fifty-three. I've never been so proud of anything in my life."],
          ["tamsinHallDay", "I've had another letter. She's well. She was so sorry to miss me, she says, she'd nipped out. She asks if I've started walking yet."],
          ["tamsinToldDay", "There's an old lady comes and sits here now. Lovely shoes. She doesn't say much. She asked me tonight if I was a good walker, as a child. Funny thing to ask."],
        ], choices: [
          { say: "Who's the letter from?", to: "letter", unless: ["tamsinBetteDay"] },
          { say: "Is your name Bet?", to: "bet", if: "betName", unless: ["betKnown", ...SETTLED] },
          { say: "Come upstairs with me. Somebody's waiting.", to: "come", if: ["betKnown", "tamsinMet"], unless: SETTLED },
          { say: "What did you tell her?", to: "told", if: "tamsinToldDay" },
          { say: "And after that?", to: "after", if: "tamsinBetteDay" },
          BYE ] },
        letter: { say: "My great-gran. She went up when my gran was in a cradle, so none of us ever met her. She writes twice a year and it's always the same, bless her. Is little Bet pulling herself up yet. Has little Bet started walking. I used to write back and say yes. Now I say, any day now.", set: "betName", choices: [
          { say: "Why?", to: "why" },
          { say: "Is your name Bet?", to: "bet", unless: ["betKnown", ...SETTLED] },
          BYE ] },
        why: { say: "Because when I told her, she wrote back how sorry she was she'd missed it. And then the next one said, is she walking yet. I couldn't keep on making her miss it.", choices: [
          { say: "Is your name Bet?", to: "bet", unless: ["betKnown", ...SETTLED] },
          BYE ] },
        bet: { say: "Not for forty years. It's Bette. Bette, of Lantern Stairs, only they put the canal through it. Who's been calling me Bet?", set: "betKnown", choices: [
          { say: "Somebody upstairs. Come and see.", to: "come", if: "tamsinMet", unless: SETTLED },
          { say: "Nobody. I saw it on the letter.", end: true } ] },
        come: { say: "Upstairs? In there? I don't... What sort of shoes has she got on? ... Red ones. With a bit of gold. They're in a painting we had. Oh. Not tonight. I can't go up like this, look at me. Tell the Sister first thing. Tell her I'll walk.", set: "tamsinBette", choices: [
          { say: "I'll tell her.", end: true } ] },
        told: { say: "I said I was late. I said they'd all given up on me, and then one day I got up and went straight across the room to the door. She laughed till she had to hold on to the bench. I don't know why I told her. I've never told anybody that.", choices: [ BYE ] },
        after: { say: "After that there won't be long, the Sister says. A month. But it's a month of evenings, you see. I'd only ever had the letters.", choices: [ BYE ] },
      },
    },
    "keeper-healer-leg": {
      name: "Denn, with his leg up",
      start: "hi",
      nodes: {
        hi: { say: "Watch the leg. Watch the... thank you. Two weeks I've been watching that door for somebody to come through it and not walk into the leg.", choices: [
          { say: "How did you break it?", to: "how" },
          { say: "What's the game?", to: "game" },
          { say: "What's the ward like at night?", to: "night" },
          BYE ] },
        how: { say: "Fighting a thing with six arms on the fourth deck. That's what I tell the lads. I fell off a cart. It wasn't moving. I'd got up on it to make a speech.", choices: [
          { say: "About what?", to: "speech" },
          BYE ] },
        speech: { say: "I'd had a drink. It was about how nobody in this town ever does anything. And they've all been to see me, every one that was there. Brought soup. So I was wrong about that, and I've a pin in my shin.", choices: [ BYE ] },
        game: { say: "Patolli. You throw the beans, you walk your stones round the cross, and you're not allowed to say you're winning. I've had Garrick's boots off him twice. He plays like a man who's listening for something.", choices: [ BYE ] },
        night: { say: "Quiet. Aurel turns his pages. Somebody cries a bit and somebody tells them the time. Then there's one upstairs that sings, about four. Nursery things. The whole ward lies there pretending it's asleep so she'll do the next verse.", set: "healQuiet", choices: [ BYE ] },
      },
    },
    "keeper-healer-awake": {
      name: "Garrick, who climbed",
      start: "hi",
      nodes: {
        hi: { say: "You're going up. No, I can tell, you keep looking at where it'd be if there wasn't a roof on. I got to the ninth. I've been down for a month. Ask me when I last slept.", when: [
          ["mindHollow", "Oh, it's you. No, we've not met. I've got a mirror, that's all. Sit down."],
        ], choices: [
          { say: "When did you last sleep?", to: "sleep" },
          { say: "What's on the ninth?", to: "ninth" },
          { say: "What are you looking for on the wall?", to: "wall" },
          BYE ] },
        sleep: { say: "In the day, a bit, when the ward's noisy. It's quiet I can't do. When it's quiet I can hear how big the room is.", choices: [ BYE ] },
        ninth: { say: "A hall with the table laid. The soup was hot. Nobody there. We ate it, there were four of us and we were starving, and it was good, and we washed the bowls, because you would. And in the morning it was laid again, for eight.", choices: [
          { say: "Who were the other four?", to: "eight" },
          BYE ] },
        eight: { say: "That's the question, isn't it. I didn't stay for lunch.", choices: [ BYE ] },
        wall: { say: "Mine. You put your hand up there when you've mended. I did it the first week, down by the end window. Blue. Only I went to look and I can't tell which. There's six that fit.", choices: [
          { say: "Put up another.", to: "another" },
          BYE ] },
        another: { say: "She says not till I've slept a night through. She says the wall's for people who are here.", choices: [ BYE ] },
      },
    },
    "keeper-healer-birth": {
      name: "Ruda, seven months along",
      start: "hi",
      nodes: {
        hi: { say: "Don't mind me. I'm not waiting for her, I'm waiting for me. It takes a minute to stand up.", when: [
          ["rollSafeDay", "She's written me down already. Look, there's a line for him. She's put him in as his own uncle. I laughed so much I nearly had him on the stairs."],
        ], choices: [
          { say: "When are you due?", to: "due" },
          { say: "What are the cords on the wall?", to: "cords" },
          BYE ] },
        due: { say: "After the flood. If it's a girl she'll be Wren. If it's a boy he'll be sorry, the way he kicks. And then I bring them up here and Sister puts them in the roll, and that's them a person.", choices: [
          { say: "Is it a good thing, to be in the roll?", to: "roll" },
          BYE ] },
        roll: { say: "It's the law. The Hall sends a man for it. ... My sister was in the roll. She'd her seventeenth birthday on a Friday and the bell went on the Saturday. My mum'd made a cake. We had it anyway. So I come here. Everyone comes here. People say she's a terrible hand with a date.", set: "rollHint", choices: [ BYE ] },
        cords: { say: "One for each of us. She ties a knot in it, every year you're still about. That's me, the yellow. My sister's is the short red one. Sister won't take it down. She says it's not finished, it's only stopped.", choices: [ BYE ] },
      },
    },
    "keeper-healer-clerk": {
      name: "Aumery, of the Hall",
      start: "hi",
      nodes: {
        hi: { say: "Good afternoon. Births, deaths, and departures. I copy the Sister's roll into the Hall's roll. We've had eleven months without a departure. The Hall is considering whether to mind.", when: [
          ["tamsinHallDay", "Good afternoon. A very satisfactory week. The lady is back in her place, and I'm told it was as if she'd never got up. The Hall has asked me to thank you. I've put it in writing. I've put it in twice."],
          ["rollToldDay", "Good afternoon. Forty-one corrections. Forty-one, and nobody will look at me in the street. I have a daughter, you know. I looked her up. I hadn't thought to look her up."],
        ], choices: [
          { say: "What's a departure?", to: "depart" },
          { say: "There's a woman upstairs who came down.", to: "tamsin", if: "tamsinMet", unless: SETTLED },
          { say: "About those births. The ages are wrong.", to: "ages", if: "rollSlip", unless: ROLL },
          { say: "Do you like the work?", to: "work" },
          BYE ] },
        depart: { say: "A going up. We don't say it in front of the patients. One is called, one goes, there's a seat at a window and a lamp in it, and the family's thanked. It's a very great honour. I say that eight or nine times a week.", choices: [ BYE ] },
        tamsin: { say: "Down? People don't come... How does she seem? Is she, forgive me, is she keeping? There'll be a lamp out. Someone will have noticed a lamp out. She must be so frightened. We could have her home by morning, and it would stop.", choices: [
          { say: "Top floor. The quiet room.", to: "sent", set: "tamsinHall" },
          { say: "I was mistaken. It's somebody's aunt.", to: "aunt" } ] },
        sent: { say: "Thank you. You've done her a kindness. I'll have them bring a chair, so she needn't walk. You needn't say anything to the Sister. I'll leave a note.", choices: [ BYE ] },
        aunt: { say: "Ah. Yes. There are a great many aunts.", choices: [ BYE ] },
        ages: { say: "Wrong? In which... May I ask how wrong? In years, or in, no. No, show me. ... These are all one ink. Oh, Sister. ... You understand I have to copy what's true.", choices: [
          { say: "Then copy it.", to: "copied", set: "rollTold" },
          { say: "It might only be the light.", to: "light" } ] },
        copied: { say: "Yes. Yes, I suppose I do. I wish you'd been a worse reader.", choices: [ BYE ] },
        light: { say: "It is a poor light. I've often said so. I believe I'll put in for a new lamp. It takes about four years.", choices: [ BYE ] },
        work: { say: "I like the handwriting. You can see when she's tired, and when it was a hard night, and when it was twins. And then I write it out again in mine, and you can't.", choices: [ BYE ] },
      },
    },
    "keeper-healer-warden": {
      name: "A Warden, off his feet",
      start: "hi",
      nodes: { hi: { say: "Bottle. Not even thrown at me. I was walking behind the man it was thrown at. Four stitches, and I'm to tell the sergeant it was a sword.", choices: [
        { say: "Does he believe it?", to: "b" }, BYE ] },
        b: { say: "He's told me the same story about his ear for ten years. It's a sort of courtesy.", choices: [ BYE ] } },
    },
    "keeper-healer-light": {
      name: "A woman who's only passing",
      start: "hi",
      nodes: { hi: { say: "I'm not stopping. I just come in for the light. I've a house, there's nothing wrong with it. It's only that it's all rooms.", choices: [
        { say: "Do you come every night?", to: "b" }, BYE ] },
        b: { say: "He never asks. He puts a cup down by me and goes back to his book. Eleven months and he's never once asked. If he did I don't think I could come.", choices: [ BYE ] } },
    },
    // (the same woman, met at home, across the canal: street-talk.js has her words)
    "st-letter": {
      name: "A woman with a loaf",
      names: [["betKnown", "Bette, of Lantern Stairs"]],
      start: "a",
      nodes: {
        a: { say: "I've had a letter from my great-grandmother. She's well. She asks if I've started walking yet.", when: [
          ["tamsinBetteDay", "Can't stop, I've a visitor. I am the visitor. I've got to get this over to the healer's while it's warm, she's never had a loaf from the new baker, she says ours burnt down."],
        ], set: "betName", choices: [
          { say: "Is your name Bet?", to: "b", if: "tamsinMet", unless: ["betKnown", ...SETTLED] },
          BYE ] },
        b: { say: "Bette, these days. Who wants to know? ... The healer's? I'm there most evenings, on the bench, for my knees. I never went in. You ask me again there. I'd want to be sitting down.", set: "betKnown", choices: [ BYE ] },
      },
    },
    // ---- what can be looked at
    "thing-healer-bowl": { name: "A bowl of water", start: "hi", nodes: { hi: { say: "Your own face, and the lantern behind it. The water is very still. You look tired, but it's you, and it's looking back.", when: [
      ["mindHollow", "Your own face. It's darker than the room is. You move, and it moves, but a little after."],
      ["mindShaken", "Your own face, in pieces. You wait for it to settle. It's your breathing doing it."],
      ["mindCruel", "Your own face. You find you'd rather not go on looking. It doesn't seem to mind."],
      ["mindKind", "Your own face, and it's bright, brighter than the lantern. You hadn't expected that. You look round for who's holding the light."],
    ], choices: [ { say: "Call your own name into it.", to: "call", calm: 0.15 }, CLOSE ] },
      call: { say: "You feel a fool. The water shivers once, all over, and is still. It's a shade warmer in here, or you are.", choices: [ CLOSE ] } } },
    "thing-healer-drawers": { name: "The wall of drawers", start: "hi", nodes: { hi: { say: "A hundred and seventy-five drawers. The new ones have paper labels: comfrey, willow, feverfew, string. The old ones have bars and dots of red, a bar for five, a dot for one, and handles worn to the shape of a thumb.", choices: [
      { say: "Open the drawer with two bars and three dots.", to: "a" },
      { say: "Open the smallest.", to: "b" },
      { say: "Open the one marked with a shell.", to: "c" },
      CLOSE ] },
      a: { say: "Grey leaves, soft as an ear, so bitter you taste them by breathing. Iztauhyatl. Someone long ago has scratched a small unhappy face inside the drawer, holding its belly.", choices: [ { say: "Try another.", to: "hi" }, CLOSE ] },
      b: { say: "Milk teeth. Forty or so, each in a twist of paper with a name on it. They aren't medicine. She just couldn't throw them out.", choices: [ { say: "Try another.", to: "hi" }, CLOSE ] },
      c: { say: "A shell was how they wrote nothing. It's empty. It has been dusted, quite recently, and there's a new sheet of paper in the bottom.", choices: [ { say: "Try another.", to: "hi" }, CLOSE ] } } },
    "thing-healer-hands": { name: "The wall of hands", start: "hi", nodes: { hi: { say: "Hundreds, one over another, red and ochre and blue and soot. Big ones, a cook's with the burn across it, a row of children's at the height of children. Some have a finger short. Under the newest you can see older ones, and under those, older.", choices: [
      { say: "Put your hand on one that fits.", to: "fit" },
      { say: "Look at the oldest.", to: "old" },
      CLOSE ] },
      fit: { say: "The third you try is yours exactly, down to the crook in the little finger. It's been there a hundred years. The stone's worn smooth under it. You weren't the first to try.", choices: [ CLOSE ] },
      old: { say: "Low by the door jamb, not paint at all but pressed into the stone while it was wet, or while stone was something that got wet. It has a ring on. Somebody keeps it clean.", choices: [ CLOSE ] } } },
    "thing-healer-register": { name: "The roll of births", start: "hi", nodes: { hi: { say: "Name, day, mother, weight, and whether it cried. Maelis's small upright hand, forty years of it. In the last column, for the Hall: age this year.", when: [
      ["rollToldDay", "The last column has been done again, all the way down, in another hand. A neat one. Here and there the pen has stopped and made a blot, and gone on."],
      ["rollSafeDay", "The last column looks quite right to you now. Some of it's faded. Some of it's a bit brown. You could swear there was tea on it."],
    ], choices: [
      { say: "Read the last column again.", to: "ages", unless: ROLL },
      { say: "Look for Bet.", to: "bet", if: "betName" },
      CLOSE ] },
      ages: { say: "Two. Two. Three. Two. Then forty, thirty-eight, fifty-one. Nobody in this quarter is fifteen. Nobody's sixteen. Two whole years of birthdays were written on one evening: the ink is all one black.", set: "rollSlip", choices: [ CLOSE ] },
      bet: { say: "Not in this book. In the one under it, in a different hand. 'Bet, Lantern Stairs. Cried. Word sent up to the great-grandmother (T.), who asks if she is walking yet.' It's fifty-three years ago this spring.", set: "betName", choices: [ CLOSE ] } } },
    "thing-healer-hair": { name: "A row of locks of hair", start: "hi", nodes: { hi: { say: "Eleven, each pinned to a slip of paper and tied with red thread, a day apart. The first is dark brown. By the fifth there's grey in it. The last is white, and very fine, and still smells faintly of a perfume you can't place, because nobody makes it.", set: "healHair", choices: [ CLOSE ] } } },
    "thing-healer-shoes": { name: "A pair of shoes", start: "hi", nodes: { hi: { say: "Red, soft, with a line of gold. A cut you've only seen on statues. The soles are clean. She walked down a hundred floors in them, and the soles are clean.", choices: [ CLOSE ] } } },
    "thing-healer-bones": { name: "The bones on the stand", start: "hi", nodes: { hi: { say: "Somebody small, wired up in brass, patient. There's a ring on one finger. A card, in very old writing: 'I was the healer here. Go on, look. I always wanted to.'", choices: [ CLOSE ] } } },
    "thing-healer-limbs": { name: "The rack of hands and legs", start: "hi", nodes: { hi: { say: "Oak, brass, boxwood; one hand of green stone, older than the rest, that nobody's ever been the right size for. A child's leg has had blocks added to it four times, so it could keep up.", choices: [ CLOSE ] } } },
    "thing-healer-chart": { name: "A chart of a person", start: "hi", nodes: { hi: { say: "Painted on linen. The roads the blood takes, in red. Three small suns: one at the crown, one at the heart, one at the liver. By the crown somebody's written, 'this one leaves when frightened', and by the liver, 'this one is only ever cross'.", choices: [ CLOSE ] } } },
    "thing-healer-mirror": { name: "A mirror, turned to the wall", start: "hi", nodes: { hi: { say: "It's only the back of a mirror. There's a list on it in charcoal, a name and a date, a name and a date. The ones she couldn't. It goes over the edge, and presumably round.", choices: [ CLOSE ] } } },
    "thing-healer-bath": { name: "The sweat-house", start: "hi", nodes: { hi: { say: "A stone dome no higher than your chest, with a hole to crawl in by. Women who've just given birth are steamed in it, with leaves, and told how well they did. The little red face over the door is the grandmother of baths. She has her eyes shut, out of politeness.", choices: [ CLOSE ] } } },
    "thing-healer-bees": { name: "The bees", start: "hi", nodes: { hi: { say: "Hollow logs, stopped at each end with clay. Small dark bees go in and out by a door the size of a lentil, one at a time, and one stands in it and looks at each of them. The honey's thin and sharp and goes on eyes.", choices: [
      { say: "Say good morning.", to: "hello", calm: 0.1 }, CLOSE ] },
      hello: { say: "The one in the doorway stops. Then she stands aside, as you would, for company.", choices: [ CLOSE ] } } },
  }, { "keeper-healer": remark,
    "keeper-healer-sitter": { shaken: "There you are. You've got the three o'clock look. Sit down, there's no one here to be brave at.", hollow: "I know that face. I shaved it for a year.", kind: "You came to see if anyone needed anything. I can always tell those, they stand in the doorway." },
    "keeper-healer-quiet": { hungry: "Oh. You've got such a look, dear. There was a man on our landing had that look, and they moved him higher up.", shaken: "You're trembling. Come here. There, there. All gone." } });

  const MAELIS = ["keeper-healer", "Maelis"], TEO = ["keeper-healer-teo", "Teo"], AUREL = ["keeper-healer-sitter", "Aurel"], TAMSIN = ["keeper-healer-quiet", "Tamsin"], BETTE = ["keeper-healer-bette", "Bette"], DENN = ["keeper-healer-leg", "Denn"], GARRICK = ["keeper-healer-awake", "Garrick"], CLERK = ["keeper-healer-clerk", "Aumery"], LIGHT = ["keeper-healer-light", "A woman"];
  window.Tale.add({
    things: [
      { key: "thing-healer-bowl", at: [13.24, G + 0.78, 158.45], name: "look into the bowl" },
      { key: "thing-healer-drawers", at: [9.6, G + 1.1, 156.2], name: "look through the drawers" },
      { key: "thing-healer-hands", at: [11.45, 1.45, 162.5], name: "look at the hands" }, { key: "thing-healer-hands", at: [14.0, 1.45, 162.5], name: "look at the hands" },
      { key: "thing-healer-register", at: [5.86, F1 + 0.83, 156.2], name: "read the roll", busy: ["knots"] },
      { key: "thing-healer-hair", at: [5.62, F2 + 1.35, 154.3], name: "look at the locks of hair" },
      { key: "thing-healer-shoes", at: [9.9, F2 + 0.05, 153.14], name: "look at the shoes" },
      { key: "thing-healer-bones", at: [19.85, G + 1.35, 161.35], name: "look at the bones" },
      { key: "thing-healer-limbs", at: [18.6, G + 1.45, 157.6], name: "look at the rack", busy: ["limbs"] },
      { key: "thing-healer-chart", at: [13.82, G + 1.45, 158.5], name: "look at the chart" },
      { key: "thing-healer-mirror", at: [9.4, F2 + 1.35, 157.52], name: "look at the back of the mirror" },
      { key: "thing-healer-bath", at: [19.45, 0.7, 150.4], name: "look at the sweat-house" },
      { key: "thing-healer-bees", at: [18.2, 1.1, 151.55], name: "watch the bees" },
    ],
    heard: [
      { id: "heal-steps", who: [TAMSIN, BETTE], if: "tamsinBetteDay", lines: [[0, "And were you frightened, when you fell off the wall?"], [1, "I was nine, Gran. I was frightened of you finding out."], [0, "I'd have been so cross."], [1, "I know. I used to pretend you were."]] },
      { id: "heal-bench", who: [TAMSIN, BETTE], if: "tamsinToldDay", lines: [[1, "Is it cold for you, out here?"], [0, "It is. Isn't it wonderful?"], [1, "... Do you want half this loaf?"], [0, "I'd like that very much."]] },
      { id: "heal-empty", who: [MAELIS, TEO], if: "tamsinHallDay", lines: [[1, "Shall I take the hair down?"], [0, "Leave it."], [1, "It's only that there's a space for tomorrow's."], [0, "I know there is, Teo."]] },
      { id: "heal-tablet", who: [MAELIS, TEO], lines: [[0, "What's this?"], [1, "Feverfew."], [0, "And this?"], [1, "Feverfew that I sneezed on."], [0, "Good. Honest. New drawer."]] },
      { id: "heal-light", who: [AUREL, LIGHT], lines: [[0, "Page forty. The tide tables."], [1, "Go on, then."], [0, "High water, four and a quarter. Low water, ten and a half."], [1, "... Read me tomorrow's."]] },
      { id: "heal-awake", who: [AUREL, GARRICK], lines: [[1, "Do you still hear it? The size of it?"], [0, "Every night."], [1, "How do you stand it?"], [0, "I put the kettle on. It's hard to be infinite near a kettle."]] },
      { id: "heal-beans", who: [DENN, GARRICK], lines: [[0, "That's your boots again."], [1, "You can't win a man's boots twice."], [0, "You can if he keeps putting them back on."], [1, "Throw."]] },
      { id: "heal-clerk", who: [MAELIS, CLERK], unless: "rollTold", lines: [[1, "A quiet year for birthdays, Sister."], [0, "It's the water."], [1, "Nobody seems to have turned sixteen."], [0, "It's very bad water."]] },
      { id: "heal-song", who: [TEO, AUREL], unless: SETTLED, set: "betName", lines: [[0, "She did the one about the boat again. All the verses."], [1, "Who's it to? She always says a name at the end."], [0, "Bet. 'There, Bet. All gone.'"], [1, "I'd wondered if it was me she was telling."]] },
    ],
    dawns: { tamsinBette: "tamsinBetteDay", tamsinHall: "tamsinHallDay", tamsinTold: "tamsinToldDay", rollSafe: "rollSafeDay", rollTold: "rollToldDay" },
  });
})();
