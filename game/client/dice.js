// Dice at the inn's gaming table (2026-12-24, the inn's own game): the
// Landing. One bone die at a time, added up: you are climbing to the ninth
// step. Stop when you like; past nine you have fallen. Then they climb
// after you. Nearest to nine keeps it, the same step is thrown again.
//
// Nobody plays for coin. The loser says something true that the table has
// not heard: win, and you learn a thing worth knowing; lose, and one of
// your own deeds is out (regard.js), from there to the whole town.
//
// The game is a talk (talk.js) with whichever of the two dicers is there,
// from the third stool; the dice lie on the table. Pure but for the die:
// Dice.roll may be replaced.
//
//   Dice.SEAT the spot (Inn.SPOTS) to play from
//   Dice.bind({ untold, tell, mine }) the player's deeds: untold() → those the inn has not heard, tell(deed), mine(deed) → the words for it
//   Dice.look(now) → [{ yours, m }] the dice on the table at `now` (ms): m a column-major matrix on Dice.cells' model
//   Dice.cells(yours) → a die's model, SIDE cells a side, its corner at 0, 0, 0
//   Dice.busy(now) → whether a die is still rolling
//   Dice.leave() clears the table
window.Dice = (() => {
  const TOP = 9, MOST = 5, SEAT = "dice3";
  const TABLE = [-30.6, 0.91, 200.4], SIZE = 0.05, SIDE = 7; // the table's middle, its top (m); a die's side (m), in cells
  const ROLL_MS = 900, NEXT_MS = 750;
  const G = { mine: [], theirs: [], secret: null, owed: [], last: 0 };
  let clock = () => (typeof performance !== "undefined" ? performance.now() : 0);
  let deeds = { untold: () => [], tell: () => {}, mine: () => "" };
  const api = { roll: () => 1 + Math.floor(Math.random() * 6) };
  const sum = (a) => a.reduce((n, d) => n + d.v, 0);
  const NUM = ["nothing", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen"];
  const NTH = ["ground", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"];
  const Cap = (t) => t[0].toUpperCase() + t.slice(1);
  function put(to, side) {
    const all = [...G.mine, ...G.theirs], from = Math.max(clock(), ...all.map((d) => d.at + NEXT_MS));
    to.push({ v: api.roll(), at: from, side, k: to.length, turn: (Math.random() - 0.5) * 0.9, spin: 2 + Math.random() * 2, tilt: Math.random() * 6.28 });
    return to[to.length - 1].v;
  }

  // ---- the game, as the talk's nodes
  function begin() { G.mine = []; G.theirs = []; put(G.mine, 0); return "play"; }
  function again() {
    put(G.mine, 0);
    const n = sum(G.mine);
    return n > TOP ? "fell" : n === TOP || G.mine.length >= MOST ? theirs() : "play";
  }
  // (they climb until they have you, or have fallen)
  function theirs() {
    const you = sum(G.mine);
    while (sum(G.theirs) < you && G.theirs.length < MOST) put(G.theirs, 1);
    const n = sum(G.theirs);
    return n === you ? "same" : n > TOP || n < you ? "won" : "lost";
  }
  const count = () => { const n = sum(G.theirs), t = G.theirs.map((d) => NUM[d.v]); return `${Cap(t.length > 1 ? `${t.slice(0, -1).join(", ")} and ${t[t.length - 1]}` : t[0])}. ${n > TOP ? `${Cap(NUM[n])}, and that's the canal.` : n === TOP ? "The landing." : `The ${NTH[n]} step.`}`; };
  // what is won: in this order, those already known passed over
  const SECRETS = [
    { id: "bell", set: "innBell", known: ["innBell", "odoBell"], say: "Him who minds the bar at night, Odo, with the cups. He was the bell-ringer, in the gate. It rang itself one night with him holding the rope, and he let go, and he walked in here and asked for work." },
    { id: "seventh", set: "innSeventh", known: ["innSeventh"], say: "They'll tell you six rooms. Go out on the quay and count the windows. Then count the ones that ever have a lamp in." },
    { id: "cellar", set: "innCellar", known: ["innCellar", "cellarSeen"], say: "There's a door under the back stair. After eleven you put your ear on it. It's a wine cellar, and somebody down there keeps winning." },
    { id: "coin", say: "My brother went up. Every month there's a coin on my sill. ... It's the same coin. I spend it, and it's the same coin." },
    { id: "booth", set: "innBooth", known: ["innBooth"], say: "The fellow in the back booth isn't drinking. One of the good houses pays him to sit there and look up. Eight years. He's never once looked at the dice." },
    { id: "loaf", set: "innLoaf", known: ["innLoaf"], say: "Marta bakes one loaf more than she counts. It goes out on the stair at dusk, ninth step. Everyone here knows. Nobody's ever said it, so now I've said it." },
    { id: "nine", say: "You know why it's nine? Because the sweeper does nine. Somebody else does the tenth. I sat out one night to see who, and I saw. I've not been past the bridge since, and I play dice." },
    { id: "age", say: "I'm older than I say. That's all of it. Three years older than I say. You don't know what I've just put in your hand." },
  ];
  function pay(flags) {
    const s = SECRETS.find((x) => !flags[`won-${x.id}`] && !(x.known || []).some((k) => flags[k]));
    G.secret = s ? s.say : "You've had everything I've got. We're playing for the noise it makes, now.";
    if (s) { flags[`won-${s.id}`] = true; if (s.set) flags[s.set] = true; }
    return "secret";
  }
  // what may be told: the two weightiest things the table has not heard
  function owe(flags) {
    G.owed = deeds.untold().slice(0, 2);
    flags.diceTell0 = !!G.owed[0]; flags.diceTell1 = !!G.owed[1];
    return "owe";
  }
  const own = (k) => ({ say: () => `"${G.owed[k] ? deeds.mine(G.owed[k]) : "..."}"`, if: `diceTell${k}`, to: () => { if (G.owed[k]) deeds.tell(G.owed[k]); return "told"; } });
  const BYE = { say: "Farewell.", end: true };
  const PLAY = { say: "Deal me in.", to: begin, if: "atDice" }, MORE = { say: "Again.", to: begin };

  const nodes = (hi, voice) => ({
    hi: { say: hi, when: [["cold-inn", "They say all sorts about you. Sit down, if you're sitting down. The dice don't listen."]], choices: [
      PLAY,
      { say: "I'd like a game.", to: "sit", unless: "atDice" },
      { say: "What are you playing?", to: "rules" },
      BYE ] },
    sit: { say: "There's the stool. It's nobody's. Sit, and say so.", choices: [ BYE ] },
    rules: { say: "The Landing. One die, and another, and you add them up. You're climbing to the ninth step. Stop when you like. Go past nine and you've fallen in the canal. Then I climb after you, and nearest to nine keeps it.", choices: [
      { say: "What's the stake?", to: "stake" }, PLAY, BYE ] },
    stake: { say: "Not coin. Coin's just coin. Loser says something true, and it has to be a thing the table's not heard. You'd be surprised how dear that gets.", choices: [ PLAY, BYE ] },
    play: { say: () => { const n = sum(G.mine), v = G.mine[G.mine.length - 1].v; return `${Cap(NUM[v])}. ${G.mine.length > 1 ? "That's you on" : "You're on"} the ${NTH[n]} step.${n >= 7 ? " It's a nice view from there." : ""}`; }, choices: [
      { say: "Throw again.", to: again },
      { say: "I'll stop here.", to: theirs } ] },
    fell: { say: () => `${Cap(NUM[G.mine[G.mine.length - 1].v])}. ${Cap(NUM[sum(G.mine)])}. Mind the water, it's cold this time of year.`, choices: [{ say: "What do I owe?", to: owe }] },
    same: { say: () => `${count()} Same step as you. Nobody keeps it.`, choices: [MORE, BYE] },
    won: { say: () => `${count()} Yours.`, choices: [{ say: "Then tell me something true.", to: null }] },
    lost: { say: () => `${count()} Mine, I think.`, choices: [{ say: "What do I owe?", to: owe }] },
    secret: { say: () => G.secret, choices: [MORE, BYE] },
    owe: { say: "One true thing. One we've not heard. Take your time, but we can see you taking it.", choices: [
      own(0), own(1),
      { say: "I'm afraid of the stair.", to: "afraid" },
      { say: "I've got nothing.", to: "nothing" } ] },
    told: { say: voice.told, choices: [MORE, BYE] },
    afraid: { say: voice.afraid, choices: [MORE, BYE] },
    nothing: { say: voice.nothing, choices: [MORE, BYE] },
  });
  const S = {
    "keeper-inn-itzal": { name: "Itzal, at the dice", start: "hi", nodes: nodes("Your throw or mine? No, you're not in it. You've just got a face like someone who's in it.", {
      told: "... Well. That's a real one. You'll want to know I don't tell people things. She does. She tells everybody. That's half the game.",
      afraid: "That's true, and it's not news. Everybody at this table's afraid of the stair. It's why the table's at this end.",
      nothing: "Nobody's got nothing. You looked at the door when you said it. ... Have it your way. We'll remember you had nothing." }) },
    "keeper-inn-zuri": { name: "Zuri, at the dice", start: "hi", nodes: nodes("Don't stand behind me, love, I'll think you're luck. Stand where I can see you, and then you're company.", {
      told: "Oh, that's good. That's very good. ... I'll have told four people by the time you've got your boots on. You did know that? It's only fair you know that.",
      afraid: "Aren't you sweet. That one's a copper a dozen. But you said it nicely, so I'll take it.",
      nothing: "Nothing! At your age. ... No, no, you're allowed. It's just the ones with nothing that I walk home behind." }) },
  };
  for (const k of Object.keys(S)) S[k].nodes.won.choices[0].to = pay;
  if (window.Talk) window.Talk.add(S, {
    "keeper-inn-itzal": { hollow: "You throw like it's already landed.", hungry: { say: "Not at this table. Not with those eyes.", shun: true } },
    "keeper-inn-zuri": { shaken: "Put your hands flat on the wood, love. There. The wood's not going anywhere.", hungry: { say: "We've finished. We've just finished. Good night.", shun: true } },
  });

  // ---- the dice on the table
  // the pips by face: +y 1, -y 6, +x 2, -x 5, +z 3, -z 4 (opposite faces make seven)
  const PIPS = { 1: [[3, 3]], 2: [[1, 1], [5, 5]], 3: [[1, 1], [3, 3], [5, 5]], 4: [[1, 1], [1, 5], [5, 1], [5, 5]], 5: [[1, 1], [1, 5], [3, 3], [5, 1], [5, 5]], 6: [[1, 1], [1, 3], [1, 5], [5, 1], [5, 3], [5, 5]] };
  function cells(yours) {
    const out = [], M = SIDE - 1, base = yours ? [214, 202, 172] : [104, 34, 28], pip = yours ? [34, 26, 22] : [226, 206, 158];
    const dot = (face, a, b) => PIPS[face].some(([p, q]) => p === a && q === b);
    for (let x = 0; x <= M; x++) for (let y = 0; y <= M; y++) for (let z = 0; z <= M; z++) {
      const edge = [x, y, z].filter((v) => v === 0 || v === M).length;
      if (edge === 0 || edge === 3) continue; // (hollow, the corners worn off)
      const p = edge === 1 && ((y === M && dot(1, x, z)) || (y === 0 && dot(6, x, z)) || (x === M && dot(2, y, z)) || (x === 0 && dot(5, y, z)) || (z === M && dot(3, x, y)) || (z === 0 && dot(4, x, y)));
      out.push({ part: 0, x, y, z, rgb: p ? pip : edge > 1 ? base.map((v) => v * 0.88) : base });
    }
    return out;
  }
  // rows of a turn that brings face v up
  const UP = { 1: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], 6: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], 2: [[0, -1, 0], [1, 0, 0], [0, 0, 1]], 5: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], 3: [[1, 0, 0], [0, 0, 1], [0, -1, 0]], 4: [[1, 0, 0], [0, 0, -1], [0, 1, 0]] };
  const mul = (a, b) => a.map((r) => [0, 1, 2].map((j) => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));
  const about = ([x, y, z], t) => { const c = Math.cos(t), s = Math.sin(t), k = 1 - c; return [[c + x * x * k, x * y * k - z * s, x * z * k + y * s], [y * x * k + z * s, c + y * y * k, y * z * k - x * s], [z * x * k - y * s, z * y * k + x * s, c + z * z * k]]; };
  function look(now, cellM) {
    const s = SIZE / (SIDE * cellM), out = [];
    for (const d of [...G.mine, ...G.theirs]) {
      const u = (now - d.at) / ROLL_MS;
      if (u < 0) continue;
      const t = Math.min(1, u), e = 1 - (1 - t) * (1 - t), hop = Math.abs(Math.cos(t * Math.PI * 2.5)) * (1 - t) * (1 - t);
      const to = [TABLE[0] - 0.17 + d.k * 0.08 + (d.side ? 0.02 : 0), TABLE[2] - (d.side ? 0.265 : 0.36)], from = d.side ? [TABLE[0] + 0.45, TABLE[2] + 0.1] : [TABLE[0] + 0.1, TABLE[2] - 0.62];
      const left = (1 - e) * d.spin * 2 * Math.PI, r = mul(about([Math.cos(d.tilt), 0, Math.sin(d.tilt)], left), mul(about([0, 1, 0], d.turn + left * 0.3), UP[d.v]));
      const at = [from[0] + (to[0] - from[0]) * e, TABLE[1] + SIZE * (0.5 + 0.22 * Math.abs(Math.sin(left))) + 0.16 * hop, from[1] + (to[1] - from[1]) * e], half = (SIDE * cellM) / 2;
      const m = new Float32Array(16);
      for (let c = 0; c < 3; c++) for (let q = 0; q < 3; q++) m[c * 4 + q] = r[q][c] * s;
      for (let q = 0; q < 3; q++) m[12 + q] = at[q] - s * half * (r[q][0] + r[q][1] + r[q][2]);
      m[15] = 1;
      out.push({ yours: !d.side, m, landed: t >= 1 });
    }
    return out;
  }
  const busy = (now) => [...G.mine, ...G.theirs].some((d) => now < d.at + ROLL_MS);
  const bind = (d) => { deeds = { ...deeds, ...d }; };
  return Object.assign(api, { SEAT, TABLE, SCRIPTS: S, SECRETS, bind, look, cells, busy, leave: () => { G.mine = []; G.theirs = []; }, state: G, clock: (f) => { clock = f; } });
})();
