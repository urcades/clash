// The smithy on Lantern Quay (tools/tower-smithy.py; 2026-12-24, "love + life
// + detail in the same manner we've done so to the inn"): the ways through
// the house, its people with their days and their work, what they say, and
// what became of the cart the old master brought down (house.js, talk.js,
// tale.js have how each of these goes).
//
// The story, for whoever adds to it. Whatever this shop sells goes up the
// Tower, and comes down again without the one who bought it; the day book
// has the names. The old master (Ysolt's father) went up for iron and found
// a forge lit, its anvil warm, nobody at it, and a rack of finished blades,
// each with this shop's own mark. He broke them up, brought them down as
// bars, and everything sold since was beaten out of them. One bar is left,
// with another mark on it: the one Nahia has been drawing, and thinks is
// hers. Told of (smithTold), put back (smithQuit) or finished (smithDone),
// it shows from the next morning.
(() => {
  if (!window.House) return;
  const G = 0.15, F1 = 4.35, F2 = 7.85, C = -3; // the floors (m)
  const N_ = -Math.PI, S_ = 0, E_ = -Math.PI / 2, W_ = Math.PI / 2; // facing +z, -z, +x, -x
  const N = {
    // the quay, the arcade, the alley and the yard
    quay: [36.8, 0, 191.5], step: [36.8, 0, 195.3], arcade: [36.8, 0.1, 198.3], wheelside: [34.9, 0.1, 197.6],
    alleyS: [39.7, 0, 195.4], alley: [39.8, 0, 204], lot: [40.2, 0, 209.2], yard: [39.9, 0, 214.4],
    // the shop
    shop: [36.8, G, 200.9], aisle: [36.7, G, 203.8], shopN: [36.0, G, 206.4], behindN: [34.2, G, 206.3], behind: [34.15, G, 203.9], arch: [35.6, G, 207.95],
    // the forge hall
    hallS: [35.6, G, 209.5], hall: [35.6, G, 211.8], forge: [35.5, G, 214.5], yardIn: [37.4, G, 214.4], hallW: [32.2, G, 214.7], hearthW: [31.85, G, 216.7], foot: [30.5, G, 217.5],
    under: [32.2, G, 209.65], cellarDoor: [30.55, G, 209.65], cellarTop: [30.5, G, 210.5],
    // the cellar
    cellarFoot: [30.5, C, 215.6], cellarW: [30.6, C, 217.15], cellarM: [32.9, C, 217.12], cellar: [34.4, C, 216.6],
    // the gallery and the first floor
    top1: [30.5, F1, 209.7], gallery: [33.5, F1, 209.7], galleryE: [36.25, F1, 209.4], pass: [36.3, F1, 207.0], pass2: [36.3, F1, 204.95], pass3: [36.3, F1, 203.4],
    kitchen: [36.35, F1, 201.8], kitchenN: [34.2, F1, 201.5], hearth: [33.9, F1, 199.6], kitchenS: [34.3, F1, 197.95], kitchenE: [37.0, F1, 197.95], window: [35.1, F1, 197.2], balcony: [35.1, F1, 195.75],
    in_brannoc: [34.6, F1, 204.95],
    // the second
    foot2: [37.5, F1, 207.05], top2: [37.5, F2, 200.93], corr2: [36.55, F2, 200.93], corr2m: [33.75, F2, 200.93], corr2w: [33.5, F2, 200.93],
    in_ysolt: [36.45, F2, 199.35], in_nahia: [33.4, F2, 199.35], in_master: [33.75, F2, 202.6], master: [34.4, F2, 203.4],
  };
  const WAYS = [
    ["bridge", "quay"], ["quay", "quayE"], ["quay", "step"], ["step", "arcade"], ["arcade", "wheelside"], ["step", "alleyS"], ["alleyS", "alley"], ["alley", "lot"], ["lot", "yard"],
    ["arcade", "shop", "front"], ["shop", "aisle"], ["aisle", "shopN"], ["shopN", "behindN"], ["behindN", "behind"], ["shopN", "arch"], ["behindN", "arch"], ["arch", "hallS"],
    ["hallS", "hall"], ["hall", "forge"], ["forge", "yardIn"], ["yardIn", "yard", "yard"], ["forge", "hallW"], ["hall", "hallW"], ["hallW", "hearthW"], ["hearthW", "foot"],
    ["hallS", "under"], ["under", "cellarDoor", "cellar"], ["cellarDoor", "cellarTop"], ["cellarTop", "cellarFoot"], ["cellarFoot", "cellarW"], ["cellarW", "cellarM"], ["cellarM", "cellar"],
    ["foot", "top1"], ["top1", "gallery"], ["gallery", "galleryE"], ["galleryE", "pass", "gallery"], ["pass", "pass2"], ["pass2", "pass3"], ["pass3", "kitchen", "kitchen"], ["pass2", "in_brannoc", "brannoc"],
    ["kitchen", "kitchenN"], ["kitchenN", "hearth"], ["hearth", "kitchenS"], ["kitchen", "kitchenE"], ["kitchenS", "window"], ["kitchenE", "window"], ["window", "balcony", "balcony"],
    ["pass", "foot2"], ["foot2", "top2"], ["top2", "corr2"], ["corr2", "corr2m"], ["corr2m", "corr2w"], ["corr2", "in_ysolt", "ysolt"], ["corr2w", "in_nahia", "nahia"], ["corr2m", "in_master", "master"], ["in_master", "master"],
  ];
  const SPOTS = {
    goneQ: ["quay", 36.8, 0, 191.5, 0, "away"],
    counter: ["behind", 34.15, G, 203.6, E_, "stand"], day: ["behind", 34.15, G, 204.3, E_, "stand"],
    anvil: ["hallW", 34.2, G, 216.95, S_, "hammer"], sledge: ["forge", 34.25, G, 215.22, N_, "strike"], bellows: ["hearthW", 32.0, G, 216.75, N_, "bellows"],
    bench: ["hall", 36.95, G, 211.75, E_, "file"], small: ["hallW", 32.6, G, 213.95, S_, "tap"], sweep: ["hall", 34.6, G, 212.4, S_ + 0.4, "sweep"], shopSweep: ["shop", 36.9, G, 202.6, S_, "sweep"],
    trough: ["forge", 35.85, G, 216.6, E_, "stand"], fireside: ["forge", 35.3, G, 217.3, N_, "stand"],
    grind: ["wheelside", 32.66, 0.1, 198.35, E_, "grind"], bells: ["wheelside", 32.95, 0.1, 198.85, N_, "stand"], porch: ["arcade", 37.72, 0.1, 197.9, W_, "sit"],
    wall0: ["aisle", 37.2, G, 201.4, E_, "stand"], wall1: ["aisle", 37.2, G, 203.2, E_, "stand"], wall2: ["aisle", 37.2, G, 205.6, E_, "stand"], ask: ["aisle", 36.0, G, 203.75, W_, "stand"], ask2: ["aisle", 36.0, G, 204.7, W_, "stand"],
    coal: ["forge", 35.95, G, 214.6, N_ + 0.9, "stand"], cart: ["lot", 41.7, 0, 210.4, N_, "stand"], yardwall: ["yard", 39.9, 0, 213.2, W_, "stand"],
    chairNW: ["hearth", 34.75, F1, 200.2, E_, "sit"], chairSW: ["hearth", 34.75, F1, 198.95, E_, "sit"], chairNE: ["kitchen", 36.25, F1, 200.2, W_, "sit"], chairSE: ["kitchenE", 36.25, F1, 198.95, W_, "sit"],
    kitchenSettle: ["kitchenN", 33.35, F1, 202.15, S_, "sit"], settle2: ["kitchenN", 32.75, F1, 202.15, S_, "sit"], kitchenChair: ["kitchenS", 32.7, F1, 197.55, N_, "sit"], balcony: ["window", 35.1, F1, 195.75, S_, "stand"], rail: ["gallery", 34.8, F1, 210.05, N_, "stand"],
    bedB: ["in_brannoc", 32.75, F1, 206.55, S_, "lie"], bedM: ["in_nahia", 32.66, F2, 197.85, N_, "lie"], bedY: ["in_ysolt", 37.4, F2, 197.85, N_, "lie"], cot: ["galleryE", 37.62, F1, 209.32, N_, "lie", 0.58],
    draw: ["in_nahia", 34.2, F2, 197.75, S_, "stool"], masterDesk: ["master", 35.25, F2, 203.4, E_, "sit"], masterStand: ["master", 34.5, F2, 204.6, W_, "stand"],
    under: ["cellar", 34.42, C, 216.9, E_, "strike"], face: ["cellar", 35.8, C, 215.6, E_, "stand"],
  };

  // ---- the work. `beat`: which blow of the round it is, and how far into
  // it; two at one anvil keep one time (main.js sounds the same count)
  const EVERY = 1.1, ROUND = 9; // s a blow, blows in a round, the last two of them spent turning the piece
  const beat = (t, off = 0) => { const u = t / EVERY + off, k = Math.floor(u); return { k, n: ((k % ROUND) + ROUND) % ROUND, u: u - k }; };
  // how high the hammer is: 1 at the top, 0 on the iron at u = 0
  const swing = (u) => (u < 0.14 ? 0.18 * Math.sin((u / 0.14) * Math.PI) : u < 0.7 ? (1 - Math.cos(((u - 0.14) / 0.56) * Math.PI)) / 2 : u < 0.78 ? 1 : 1 - ((u - 0.78) / 0.22) ** 2);
  const smite = (set, arm, b, two) => {
    const h = b.n < ROUND - 2 ? swing(b.u) : b.n === ROUND - 2 ? 0.16 : 0.1 + 0.06 * Math.sin(b.u * Math.PI * 2);
    arm("right", 12 + 84 * h, 4 - 6 * h, 44 + 62 * h); set("right-fingers", 0, 80); set("right-hand", 0, -6 + 26 * h);
    if (two) { arm("left", 22 + 72 * h, -20, 52 + 48 * h); set("left-fingers", 0, 80); }
    else { arm("left", 26, -6, 48 + (b.n >= ROUND - 2 ? 8 * Math.sin(b.u * Math.PI * 4) : 0)); set("left-fingers", 0, 80); }
    set("torso", 1, 19 - 15 * h); set("torso", 0, two ? 0 : -10 * h); set("head", 1, 14 + 6 * h); set("neck", 1, 8);
    for (const [s, k] of [["left", 14], ["right", -12]]) { set(`${s}-leg`, 0, k); set(`${s}-leg`, 1, 7); set(`${s}-knee`, 0, 10); set(`${s}-foot`, 0, -k * 0.4); }
    return -0.03;
  };
  const poses = {
    hammer: (set, arm, t) => smite(set, arm, beat(t), false),
    strike: (set, arm, t) => smite(set, arm, beat(t, 0.5), true),
    // the last of it, alone: lighter, a nail or a hook
    tap: (set, arm, t) => { const b = beat(t * 1.7, 0.25), h = b.n < 6 ? swing(b.u) * 0.5 : 0.08; arm("right", 14 + 60 * h, 2, 62 + 54 * h); arm("left", 30, -10, 56); set("right-fingers", 0, 80); set("left-fingers", 0, 80); set("torso", 1, 20 - 6 * h); set("head", 1, 22); return 0; },
    bellows: (set, arm, t) => { const h = 0.5 + 0.5 * Math.cos(t * 2.1); arm("right", 92 + 46 * h, 10, 46 - 30 * h); set("right-fingers", 0, 85); arm("left", 84 + 42 * h, 2, 60 - 30 * h); set("left-fingers", 0, 85); set("torso", 1, 12 - 12 * h); for (const s of ["left", "right"]) { set(`${s}-leg`, 0, 9 * (1 - h)); set(`${s}-knee`, 0, 18 * (1 - h)); } return -0.02 * (1 - h); },
    file: (set, arm, t, i) => { const k = Math.sin(t * 3.6 + i), rest = Math.sin(t * 0.31 + i) > 0.7; arm("right", rest ? 40 : 34 + 13 * k, 2, rest ? 92 : 74 - 17 * k); arm("left", rest ? 40 : 44 + 10 * k, -6, rest ? 92 : 58 - 12 * k); set("right-fingers", 0, 80); set("left-fingers", 0, 70); set("torso", 1, rest ? 8 : 18 + 3 * k); set("head", 1, rest ? 30 : 18); return 0; },
    sweep: (set, arm, t, i) => { const s = Math.sin(t * 2.2 + i); arm("right", 34, 2, 70); arm("left", 22, 0, 42); set("right-fingers", 0, 60); set("left-fingers", 0, 60); set("torso", 0, 13 * s); set("torso", 1, 9); return 0; },
    grind: (set, arm, t, i, chair) => { chair(); const k = Math.sin(t * 0.9 + i); for (const s of ["left", "right"]) { arm(s, 40 + 3 * k, s === "left" ? 4 : 2, 44); set(`${s}-fingers`, 0, 80); } set("right-knee", 0, 70 + 12 * Math.sin(t * 6)); set("torso", 1, 16 + 2 * k); set("torso", 0, 6 * k); set("head", 0, 24); set("head", 1, 2); return -0.34; },
  };
  // where the iron is struck (main.js townWork): the kind of noise and how loud, how many sparks, and whether this beat is a blow
  const ANVIL = [34.2, G + 0.97, 216.1];
  const blow = (off, rate = 1, n = ROUND - 2) => (t) => { const b = beat(t * rate, off); return { k: b.k, hit: b.n < n }; };
  const works = {
    anvil: { beat: blow(0), at: ANVIL, sparks: 14, facts: { weight: 1600, material: "steel" } },
    sledge: { beat: blow(0.5), at: ANVIL, sparks: 20, facts: { weight: 3600, material: "iron" } },
    under: { beat: blow(0.5), at: [35.2, C + 0.72, 216.9], sparks: 10, facts: { weight: 900, material: "steel" } },
    small: { beat: blow(0.25, 1.7, 6), at: [32.6, G + 0.76, 213.2], sparks: 4, facts: { weight: 600, material: "iron" } },
    grind: { beat: (t) => ({ k: Math.floor(t / 0.09), hit: Math.sin(t * 0.9) > -0.35 }), at: [33.16, 0.86, 198.35], sparks: 2, along: [-0.75, 0.35, 0], quiet: true },
  };

  // ---- what they work with, in the body's own cells (20 mm) from the hips:
  // in the right hand (part 10), the left (6), or held by the trunk (2)
  const IRON = [70, 72, 78], FACE = [118, 122, 128], WOOD = [128, 92, 56], HOT = [255, 150, 60], BRASS = [176, 140, 70], HIDE = [92, 60, 40];
  const tool = (haft, head) => {
    // a haft out of the fist, forward and down, its head across the end
    const out = [], a = 0.68, dy = -Math.cos(a), dz = Math.sin(a), at = (d) => [-6 + d * dy, 1 + d * dz];
    for (let d = -4; d <= haft; d += 0.5) { const [y, z] = at(d); for (const x of [-15, -14]) out.push({ part: 10, x, y: Math.round(y), z: Math.round(z), rgb: d < 0 ? HIDE : WOOD }); }
    const [y0, z0] = at(haft);
    for (let k = -head; k <= head; k += 0.5) for (let x = -16; x <= -13; x++) for (let w = -1; w <= 1; w++) out.push({ part: 10, x, y: Math.round(y0 - k * dz + w * dy), z: Math.round(z0 + k * dy * 1 + w * dz), rgb: Math.abs(k) > head - 1 ? FACE : IRON });
    return out;
  };
  const tongs = () => {
    const out = [];
    for (let d = 0; d <= 30; d++) for (const s of [-1, 1]) out.push({ part: 6, x: 15 + s * (d < 18 ? 1 : 0) + (d > 26 ? s : 0), y: -8 - d, z: 1 + Math.round(d * 0.2), rgb: IRON });
    for (let d = 28; d <= 38; d++) for (const x of [15, 16]) out.push({ part: 6, x, y: -8 - d, z: 1 + Math.round(d * 0.2), rgb: d > 31 ? HOT : IRON });
    return out;
  };
  const one = (list) => { const seen = new Map(); for (const v of list) seen.set(`${v.part},${v.x},${v.y},${v.z}`, v); return [...seen.values()]; };
  const props = {
    smith: () => one([...tool(15, 4), ...tongs()]),
    sledge: () => one(tool(19, 5)),
    tack: () => one(tool(12, 3)),
    blade: () => { const out = []; for (let x = -26; x <= 18; x++) for (const y of [2, 3]) out.push({ part: 2, x, y, z: 25, rgb: y === 3 ? FACE : IRON }); for (let x = 19; x <= 26; x++) for (const y of [2, 3]) for (const z of [24, 25]) out.push({ part: 2, x, y, z, rgb: x === 19 || x === 26 ? BRASS : HIDE }); for (let y = 0; y <= 5; y++) out.push({ part: 2, x: 19, y, z: 25, rgb: BRASS }); return out; },
    spears: () => { const out = []; for (const [x, z] of [[-12, 13], [-10, 15], [-13, 16]]) for (let y = -44; y <= 58; y++) out.push({ part: 2, x: x + (y > 50 ? 0 : 0), y, z, rgb: y > 50 ? FACE : WOOD }); for (let y = 8; y <= 12; y++) for (let x = -14; x <= -9; x++) for (const z of [12, 17]) out.push({ part: 2, x, y, z, rgb: HIDE }); return out; },
    coal: () => { const out = []; for (let x = -9; x <= 9; x++) for (let y = 4; y <= 16; y++) for (let z = 13; z <= 25; z++) if (Math.abs(x) === 9 || z === 13 || z === 25 || y === 4 || y === 16) out.push({ part: 2, x, y, z, rgb: y >= 15 ? [38, 36, 38] : (x + z + y) % 5 ? [120, 96, 60] : [90, 70, 44] }); return out; },
  };

  // ---- the people
  const AWAY = [[0, "goneE"]];
  const CAST = [
    { name: "keeper-smith", form: 0, outfit: "peasant", dye: "russet", trim: "black", kit: "light", prop: { kind: "smith", at: ["hammer"] },
      day: [[5, "chairNE"], [5.7, "anvil"], [8.3, "counter"], [12.2, "anvil"], [13.2, "chairNE"], [14.7, "anvil"], [16.2, "counter"], [18.5, "chairNE"], [20.2, "day"], [21.4, "kitchenSettle"], [22.6, "bedB"]],
      turns: [["smithDoneDay", [[5, "chairNE"], [5.7, "bellows"], [8.3, "counter"], [12.2, "bench"], [13.2, "chairNE"], [14.7, "bench"], [16.2, "counter"], [18.5, "chairNE"], [20.2, "day"], [21.4, "kitchenSettle"], [22.6, "bedB"]]],
        ["smithToldDay", [[4.6, "anvil"], [8.3, "counter"], [12.2, "anvil"], [16.2, "counter"], [18.5, "chairNE"], [20.2, "anvil"], [21.6, "masterStand"], [23.2, "bedB"]]]] },
    { name: "smith-nahia", form: 1, outfit: "peasant", dye: "madder", trim: "black", kit: "light", prop: { kind: "sledge", at: ["strike", "hammer"] },
      day: [[0.8, "under"], [4.2, "bedM"], [9.3, "chairSW"], [9.9, "bench"], [12.2, "sledge"], [13.2, "chairSW"], [14.7, "sledge"], [16.2, "bench"], [18.5, "chairSW"], [20.2, "balcony"], [21.1, "draw"], [22.4, "bedM"]],
      turns: [["smithDoneDay", [[0, "bedM"], [6, "chairSW"], [6.6, "anvil"], [11.6, "bench"], [12.2, "anvil"], [13.2, "chairSW"], [14.7, "anvil"], [17.6, "balcony"], [18.5, "chairSW"], [20.2, "settle2"], [22, "bedM"]]],
        ["smithToldDay", AWAY],
        ["smithQuitDay", [[0, "bedM"], [5.2, "chairSW"], [5.8, "sledge"], [8.4, "bench"], [12.2, "sledge"], [13.2, "chairSW"], [14.7, "sledge"], [16.2, "porch"], [18.5, "chairSW"], [20.2, "settle2"], [21.4, "draw"], [22.6, "bedM"]]]] },
    { name: "smith-tobin", form: 0, outfit: "peasant", dye: "weld", trim: "russet", kit: "none", prop: { kind: "broom", at: ["sweep"] },
      day: [[4.4, "bellows"], [8.4, "chairSE"], [8.9, "shopSweep"], [9.6, "small"], [11.2, "yardwall"], [12.1, "bellows"], [13.2, "chairSE"], [14.6, "bellows"], [16.3, "sweep"], [17.2, "yardwall"], [18.4, "chairSE"], [20.1, "small"], [21.2, "rail"], [21.8, "cot"]],
      turns: [["smithDoneDay", [[4.4, "sweep"], [5.6, "trough"], [8.3, "bellows"], [11.6, "small"], [12.1, "bellows"], [13.2, "chairSE"], [14.6, "bellows"], [17.6, "yardwall"], [18.4, "chairSE"], [20.1, "small"], [21.2, "rail"], [21.8, "cot"]]]] },
    { name: "smith-ysolt", form: 1, outfit: "chiton", dye: "linen", trim: "woad", kit: "none", prop: { kind: "blade", at: ["grind"] },
      day: [[6.4, "chairNW"], [7.1, "grind"], [11.4, "bells"], [11.8, "kitchenChair"], [13.2, "chairNW"], [14.7, "grind"], [17.9, "bells"], [18.4, "chairNW"], [20.3, "kitchenChair"], [21.8, "masterDesk"], [23.1, "bedY"]] },
    // whose son's sword hangs on the long wall
    { name: "smith-nerea", form: 1, outfit: "chiton", dye: "black", trim: "linen", kit: "dyed", day: [[0, "goneE"], [17.0, "wall1"], [18.6, "goneE"]],
      turns: [["smithSoldDay", [[0, "goneE"], [17.0, "porch"], [18.6, "goneE"]]]] },
    // the charcoal burner's man before it is light; a Warden with what came down in the night
    { name: "smith-collier", form: 0, outfit: "nomad", dye: "black", trim: "black", kit: "none", prop: "sack", day: [[0, "goneE"], [4.3, "coal"], [5.9, "goneE"]] },
    { name: "smith-warden", form: 1, outfit: "peasant", dye: "madder", trim: "black", kit: "light", prop: "spears", day: [[0, "goneE"], [8.2, "ask"], [9.6, "goneE"], [14.6, "cart"], [16, "goneE"]] },
    // who buys: climbers mostly
    { day: [[0, "goneE"], [9.8, "wall0"], [11.4, "goneE"], [15.8, "wall0"], [17.2, "goneE"]], outfit: "nomad", dye: "green" },
    { day: [[0, "goneE"], [10.0, "wall2"], [11.6, "ask2"], [12, "goneE"], [19.4, "wall2"], [20.5, "ask2"], [21.2, "goneE"]], dye: "woad" },
    { day: [[0, "goneS"], [11.6, "wall1"], [13.8, "goneS"], [16.8, "ask"], [18.7, "goneS"]], outfit: "druid", dye: "murrey" },
  ];
  const inside = (p) => p[0] < 38.8 && ((p[1] > -3.4 && p[1] < 13 && p[0] > 31.4 && p[2] > 195.8 && p[2] <= 208.2) || (p[1] > -3.4 && p[1] < 9 && p[0] > 29.2 && p[2] > 208.2 && p[2] < 220.2));
  window.House.add({ id: "smithy", needs: "hearth-smithy", doors: "door-smithy-", leaves: { front: ["front-half"], yard: ["yard-half"] }, inside, nodes: N, ways: WAYS, spots: SPOTS, cast: CAST, poses, props, works,
    holds: { spears: "staff" }, rests: ["hammer", "strike", "tap", "bellows", "file", "sweep"], says: { under: { "smith-nahia": "smith-nahia-under" } } });

  // ---- what they say
  const BYE = window.Talk.BYE, OVER = ["smithToldDay", "smithQuitDay", "smithDoneDay"], SET = ["smithTold", "smithQuit", "smithDone"];
  const scripts = {
    "keeper-smith": {
      name: "Brannoc, the smith",
      start: "hi",
      nodes: {
        hi: { say: "Mind the sparks. You want an edge put on something, or you want to look at what's on the wall?", when: [
          ["smithDoneDay", "Mind the sparks. They're not mine. She has the big anvil mornings, and I work the bellows. Forty years I've wondered what this trade looks like from there."],
          ["smithToldDay", "What do you want. ... Sorry. It's a two-handed forge, this. I've the one pair."],
          ["smithQuitDay", "Mind the sparks. She was up before me. She was up before the bread. I went down and there was my striker, in daylight, asking what I was looking at."],
        ], choices: [
          { say: "What's for sale?", to: "sale" },
          { say: "Just the blade. Spare me the stories.", to: "sale", if: "mindHollow" },
          { say: "Can I mend something here?", to: "mend" },
          { say: "Could you make this again, in something else?", to: "remake" },
          { say: "What are the names on the slates?", to: "slates" },
          { say: "What do you make here?", to: "make" },
          { say: "Somebody was hammering under your floor last night.", to: "under", if: "smithRing", unless: SET },
          { say: "I read the old master's book.", to: "book", if: "smithCart", unless: "smithSaid" },
          { say: "What did you do with the bar?", to: "bar", if: "smithToldDay" },
          BYE ] },
        sale: { say: "Everything on the walls. Shields and short work behind me, then bows. The long blades down the other side, and the odd stuff after them. Knives by the arch. Take what suits you. Leave what you came in with on its peg, I'll find it a home.", choices: [
          { say: "What do I owe you?", to: "owe" },
          { say: "What are the names on the slates?", to: "slates" },
          BYE ] },
        owe: { say: "Ask me again when there's coin in this town worth the name. Go on.", choices: [
          { say: "Then how do you live?", to: "live" },
          BYE ] },
        live: { say: "Hinges. Nobody ever went up a tower to look for something to hang a door on. Hinges, kettles, the Wardens' spears. That's the living. This is the other thing.", choices: [ BYE ] },
        mend: { say: "The small anvil, back there on the left as you go in. It's for anyone. Beat your own dents out, it's how you learn what you've been doing wrong. If it's only the edge, use your own stone, or ask Ysolt out front.", choices: [
          { say: "And the big one?", to: "big" },
          BYE ] },
        remake: { say: "What's in your hand? I can. Same weapon, same hang to it, new metal. The old one goes back on its peg. What'll it be?", choices: [
          { say: "Wood. It's only for practice.", to: "remadeWood", send: "forge wooden 1" },
          { say: "Brass.", to: "remadeSoft", send: "forge brass 1" },
          { say: "Bronze.", to: "remadeSoft", send: "forge bronze 1" },
          { say: "Plain iron.", to: "remade", send: "forge iron 1" },
          { say: "Steel.", to: "remade", send: "forge steel 1" },
          { say: "The best steel you have.", to: "remadeHigh", send: "forge high-steel 1" },
          { say: "Is there anything better than steel?", to: "better" },
          { say: "Leave it as it is.", to: "hi" } ] },
        remade: { say: "There. If that was a weapon you gave me, that's a weapon I've given you back.", choices: [ { say: "Something else, then.", to: "remake" }, BYE ] },
        remadeWood: { say: "Ash, and no edge on it anywhere. It'll raise a bruise. It won't raise a widow.", choices: [ { say: "Something else, then.", to: "remake" }, BYE ] },
        remadeSoft: { say: "Handsome. It's soft, mind. It'll open a man in his shirt, and every bone it meets takes a bit off the edge. Keep a stone on you.", choices: [ { say: "Something else, then.", to: "remake" }, BYE ] },
        remadeHigh: { say: "High steel. Folded till my arm went. It bites harder and it holds. That's as far as this fire goes.", choices: [ { say: "Something else, then.", to: "remake" }, BYE ] },
        better: { say: "There's the iron that falls out of the sky, that's heavy and mean. There's mithril, that weighs nothing and goes through a plate like a gossip through a door. And there's adamantine, and that goes through whatever it likes. I've seen each of them once. None of it melts in a fire I can build.", choices: [
          { say: "And past those?", to: "jade" },
          { say: "Then make this one again, in what you've got.", to: "remake" },
          BYE ] },
        jade: { say: "High jade. It isn't a metal, and nobody ever made it. It's a stone, it weighs like a loaf, and it goes through plate as if the plate had changed its mind. It sings when it lands. My gran had the old word for it. Sawatsa. She'd only say it outdoors.", choices: [
          { say: "Then make this one again, in what you've got.", to: "remake" },
          BYE ] },
        big: { say: "The big one's older than the house. They built the house round it. You can't get it out by any door, we've measured.", choices: [ BYE ] },
        slates: { say: "Who had it last.", set: "smithMarks", choices: [
          { say: "Had it?", to: "had" },
          { say: "Never mind.", to: "hi" } ] },
        had: { say: "It goes up on somebody's belt. After a while a Warden brings it down in that cart, or a climber does, or it's lying on the stair one morning. I take out the notches, rub out the name, and hang it up. The sword on the third peg has been sold nineteen times.", choices: [
          { say: "Do you tell people that?", to: "tell" },
          { say: "And the ones that don't come down?", to: "stay" },
          BYE ] },
        tell: { say: "I tell anyone who asks. You're the second.", choices: [
          { say: "Who was the first?", to: "first" },
          BYE ] },
        first: { say: "She comes in of an evening, about the time the lamps are lit. She doesn't buy. Leave her be, or be kind to her. One of the two.", choices: [ BYE ] },
        stay: { say: "Ha. No. That's the thing you'd think, isn't it. They all come down. Sooner or later there's not one of ours that hasn't. It's only the hands that don't.", choices: [
          { say: "All of them? Why?", to: "why" },
          BYE ] },
        why: { say: "I make them. I don't ask them where they've been.", choices: [ BYE ] },
        make: { say: "Blades, mostly. Mended more than made, these days. The old forges in the Tower's foot ran hotter than anything I've got, and nobody alive remembers how they were fed.", choices: [
          { say: "The Tower has forges?", to: "forges" },
          { say: "Who's the old fellow over the fire?", to: "god" },
          { say: "Who works here with you?", to: "who" },
          { say: "Back to the wall, then.", to: "hi" },
          BYE ] },
        god: { say: "He was in the wall when they dug for the hearth. An old man with a fire on his head. My gran called him Huehueteotl, that's only 'the old, old one', and she gave him the first crust of the loaf. So he gets the first crust. I've had worse masters.", choices: [ BYE ] },
        who: { say: "Nahia strikes for me. Tobin blows the fire and burns his thumbs. Ysolt does the edges, out front, and don't tell her it's a pity about her eyes. It was her father had the place.", choices: [
          { say: "Who buys swords in a town this quiet?", to: "buys" },
          BYE ] },
        buys: { say: "Climbers. Gate wardens. The odd fool who thinks the Court still pays a bounty on what comes down the stair. It doesn't. It hasn't for a long time.", choices: [
          { say: "The Court?", to: "court" },
          BYE ] },
        court: { say: "Up there. Was, anyway. Ask the steward in the Hall if you want the long version. I've iron to quench.", choices: [ BYE ] },
        forges: { say: "Had. Up past the first deck. My grandfather's master went up for the iron they left. Came back with a cart of it, and never went up again. Never said why, either.", choices: [
          { say: "I might go and look.", to: "look" },
          { say: "Is any of the iron left?", to: "left" },
          BYE ] },
        left: { say: "One bar. It's shut up in his room, with the rest of what was his. I don't go in. Every blade in this shop came out of that cart, one time through the fire or another. You'll not find better iron. You'll not find iron that behaves like it, either.", set: "smithBarKnown", choices: [
          { say: "Behaves how?", to: "behaves" },
          BYE ] },
        behaves: { say: "It knows what it's going to be. You hit it, and it goes there. Good smiths have wept at that. Me, I've never much liked being agreed with.", choices: [ BYE ] },
        look: { say: "Then you'll want something better than what you're carrying. Come back when you've coin. Or don't. Folk who go up mostly don't.", choices: [ BYE ] },
        under: { say: "Pipes.", choices: [
          { say: "You've no pipes.", to: "pipes" },
          { say: "Must have been.", end: true } ] },
        pipes: { say: "No. ... I lie there and listen to it. It's good work. It's a hand I taught. And I think, if I go down, I'll have to have seen it. What is it she's got on that anvil? You've been down. I can see you've been down.", when: [
          ["!smithBar", "No. ... I lie there and listen to it. It's good work. It's a hand I taught. I don't go down. If I go down, I'll have to have seen it."],
        ], choices: [
          { say: "The last bar. She's forging it.", to: "told", if: "smithBar", set: "smithTold" },
          { say: "Ask her yourself.", to: "askher", if: "smithBar" },
          { say: "I'll leave you to your pipes.", end: true } ] },
        askher: { say: "Aye. That'd be the way of it, in a better sort of man. Go on, I've a hinge to finish.", choices: [ BYE ] },
        told: { say: "... Right. Thank you. No, thank you, I mean it. Tomorrow I'll put a lock on that door and tell her why. And then I expect she'll go.", choices: [ { say: "Goodbye.", end: true } ] },
        bar: { say: "It's back in his room, in its cloth. She went the same morning. Didn't slam the door. I could have done with her slamming the door.", choices: [
          { say: "Where did she go?", to: "went" },
          BYE ] },
        went: { say: "Toward the gate, with the sledge on her shoulder. I'd told her it was hers. ... I'll know, won't I. One way or the other, I'm the man who'll know.", choices: [ BYE ] },
        book: { say: "Did you. Then that's you, and me, and Ysolt, who had it read to her when she was nine. He never got a finished blade out of that cart, you see. He got a cart of finished blades. He sat in the yard three nights and broke them up small so nobody'd have to know.", set: "smithSaid", choices: [
          { say: "With your mark on them.", to: "mark" },
          BYE ] },
        mark: { say: "With the names on, too. Some of them he'd sold. Most he hadn't, yet. And one by one, over the years, in they came, and gave their names at that counter. My grandfather said the old man used to go white before they'd opened their mouths.", choices: [
          { say: "Was there one with your name?", to: "yours" },
          BYE ] },
        yours: { say: "I don't buy swords. I sell them. It's the only sure way I could think of.", choices: [ BYE ] },
      },
    },
    "smith-nahia": {
      name: "Nahia, the striker",
      start: "hi",
      nodes: {
        hi: { say: "If it's a blade you want, he's the shop. I'm the noise.", when: [
          ["smithDoneDay", "Morning. Stand there, not there. It's done. I sleep with it under the bed, like a child with new boots. He turned it over twice, and read the mark, and went off to see to the coal for a good long while."],
          ["smithQuitDay", "I slept. Eight hours, on my back, like something on a tomb. Is it always like that? You wake up and it's just the morning?"],
          ["smithTold", "He's been looking at me. Do you know why he's been looking at me?"],
          ["smithDone", "Tonight. It only wants the edge and the mark. Tonight."],
          ["smithQuit", "I'll take it back up after supper. I'll be glad to get it out of my hands. I keep saying that."],
          ["smithNahia", "Not up here. ... He's got ears like a cat when it's metal."],
        ], choices: [
          { say: "You look tired.", to: "tired", unless: [...SET, ...OVER] },
          { say: "What does a striker do?", to: "striker" },
          { say: "You were hammering last night.", to: "night", if: "smithRing", unless: ["smithNahia", ...SET, ...OVER] },
          { say: "What are you making, down there?", to: "making", if: "smithNahia", unless: [...SET, ...OVER] },
          { say: "What does it say, your mark?", to: "says", if: "smithDoneDay" },
          BYE ] },
        tired: { say: "I'm a heavy sleeper. It takes it out of you.", choices: [ BYE ] },
        striker: { say: "He holds it and points with the little hammer, and I hit where he pointed with the big one. Nine years. He's never once said 'there'. He'd say it's a conversation. I'd say it's him talking.", choices: [
          { say: "Do you make anything of your own?", to: "own", unless: OVER },
          BYE ] },
        own: { say: "Hinges. ... I'm to have a mark when I've a masterpiece, and a masterpiece when there's iron fit for it, and there's been no iron fit for it for nine years. So. Hinges. They're very good hinges.", choices: [ BYE ] },
        night: { say: "Did you hear it, or did somebody tell you? ... Heard it. All right. Did it sound right? The third blow, the one after the turn. Was it flat?", set: "smithNahia", choices: [
          { say: "It sounded fine.", to: "fine" },
          { say: "A little flat.", to: "flat" } ] },
        fine: { say: "It was flat. But you're kind. Come down tonight, if you like. After one. Tread on the outsides of the steps.", choices: [ BYE ] },
        flat: { say: "It was, wasn't it! It was. Nobody ever tells me. Come down tonight. After one. Tread on the outsides of the steps.", choices: [ BYE ] },
        making: { say: "One sword. My own, all of it. He'd a bar put by upstairs that he said was no use to anyone. It's the best iron I ever had under a hammer. It goes where I want before I've finished wanting it. I've even my mark ready.", when: [
          ["smithDraw", "One sword. You've seen the drawings, then. I must have drawn it forty times before I ever touched the bar. And it goes there! I hardly have to hit it. It goes where I want before I've finished wanting it."],
        ], choices: [
          { say: "Then finish it.", to: "finish", set: "smithDone" },
          { say: "Your mark is already on that bar.", to: "already", if: ["smithBar", "smithDraw"] },
          { say: "Do you know where that iron came from?", to: "from", if: "smithCart" },
          { say: "I'll say nothing.", end: true } ] },
        finish: { say: "... Yes. Yes. Two nights I've stood there with it done but for the edge, asking it if I should. Tonight, then. I'll do it on the big anvil, with the door open. Let him come down in his nightshirt and shout.", choices: [ { say: "Good luck.", end: true } ] },
        already: { say: "No. That's a flaw. It was there when I unwrapped it, a cold shut or some such, near the end. ... A ring. Three strokes. No bar over them. ... I drew that. I drew that in the spring, on the back of the coal bill. I made it up.", choices: [
          { say: "I read his book. They were all finished, when he found them.", to: "finished", if: "smithCart" },
          { say: "Maybe it was a flaw.", to: "flaw" } ] },
        flaw: { say: "It's a good mark. Anybody might think of it. ... Anybody might.", choices: [
          { say: "Finish it, then.", to: "finish", set: "smithDone" },
          { say: "Leave it alone.", to: "quit", set: "smithQuit" },
          { say: "I'll let you think.", end: true } ] },
        from: { say: "The Tower. Everyone knows that. The old man found it lying about up there. ... What? Why have you got that face on?", choices: [
          { say: "He found swords. With this shop's mark on. He melted them.", to: "finished" },
          { say: "No reason.", end: true } ] },
        finished: { say: "So it isn't going where I want. It's going where it was. ... Every one of them on that wall. I've struck for every one of them. I thought I was getting good.", choices: [
          { say: "You are. Finish it. Put your own mark on it.", to: "finish2", set: "smithDone" },
          { say: "Put it back in its cloth, and go to bed.", to: "quit", set: "smithQuit" },
          { say: "I'm sorry.", end: true } ] },
        finish2: { say: "Somebody made it. Some time or other. It says so on it. And if it says it's me, then I'd better go down there and have done it, hadn't I? Or who did?", choices: [ { say: "Good luck.", end: true } ] },
        quit: { say: "Aye. ... Aye. There's iron comes down the canal from the plain that's never been anything in its life. It's horrible stuff. It fights you all the way. ... I'd forgotten it did that.", choices: [ { say: "Sleep well.", end: true } ] },
        says: { say: "It says it's me. That's all they ever say. Funny, though. I cut it with a new punch, clean as you like, and when I wiped the black off it looked as if it'd been there for years.", choices: [ BYE ] },
      },
    },
    "smith-tobin": {
      name: "Tobin, at the bellows",
      start: "hi",
      nodes: {
        hi: { say: "Don't touch that one, it's hot. Or that one. That one isn't, that's just black. ... No, it is, it's hot.", when: [
          ["smithDoneDay", "She let me hold the tongs! For the whole of the quench! Look at my eyebrow. Isn't it good?"],
          ["smithToldDay", "It's quiet, isn't it? He keeps pointing at it with the little hammer. And then he remembers."],
          ["smithQuitDay", "There's only three again. At night. I sleep right through. I sort of miss it."],
        ], choices: [
          { say: "How long have you been at the bellows?", to: "long" },
          { say: "What are you making?", to: "nail" },
          { say: "Only three what?", to: "three", if: "smithQuitDay" },
          { say: "Do you hear anything at night, up on that gallery?", to: "hear", unless: OVER },
          BYE ] },
        long: { say: "Since the pears. The fire wants one thing, he says, and it's my job to find out what. I think it's more bellows. It's always been more bellows so far.", choices: [
          { say: "Does it ever go out?", to: "out" },
          BYE ] },
        out: { say: "I did let it, once. I was that scared. But the floor stays warm. You put your hand flat, there, by the stair door. It's never cold. So I got it lit again and nobody knew. Don't tell.", set: "smithWarm", choices: [
          { say: "What's under there?", to: "below" },
          BYE ] },
        below: { say: "Charcoal and spiders, Nahia says. You go down by the little door under the stair. I don't. There's a face.", choices: [ BYE ] },
        nail: { say: "A nail. It's my hundred and twelfth. It's to be the same as the hundred and eleventh, that's the whole trick of it, he says. Any fool can make one good nail.", choices: [
          { say: "Is it the same?", to: "same" },
          BYE ] },
        same: { say: "It's a hook, now.", choices: [ BYE ] },
        hear: { say: "Rain. Brannoc snoring. The cat. And there's three hammers in this house, his and hers and mine, and they're all on the rack when I go up. And some nights I lie there and there's one going. Tink, tink, tink. Under everything.", set: "smithRing", choices: [
          { say: "When?", to: "when" },
          BYE ] },
        when: { say: "After one. Till about when the coal comes. I counted it once to get to sleep and it keeps better time than I do.", choices: [ BYE ] },
        three: { say: "Hammers. Nobody ever listens to me.", choices: [ BYE ] },
      },
    },
    "smith-ysolt": {
      name: "Ysolt, at the grindstone",
      start: "hi",
      nodes: {
        hi: { say: "Climber. Left hip. You've been in a doorway with somebody lately. Don't look so surprised, dear, you clank.", when: [
          ["smithDoneDay", "Hush a moment. ... There. Hear that? That's a smith and she's enjoying herself. My father never once made that noise."],
          ["smithToldDay", "I'm not grinding for him this week. He knows why. He did right, and I'm not grinding for him this week."],
          ["smithQuitDay", "She brought it back up to his room last night. She'd her shoes off, so as not to wake me. I've been blind forty years, and they still take their shoes off."],
        ], choices: [
          { say: "You can hear what I carry?", to: "hear" },
          { say: "What are the bells for?", to: "bells" },
          { say: "This was your father's shop?", to: "father" },
          { say: "Who lights the candle in his room?", to: "candle", if: "smithStamp" },
          { say: "What was in the cart?", to: "cart", if: ["smithMarks"], unless: "smithCart" },
          { say: "Somebody is working at night.", to: "night", if: "smithRing", unless: [...SET, ...OVER] },
          BYE ] },
        hear: { say: "Everything rings. Good steel says one thing and stops. Bad steel goes on explaining. People are much the same.", choices: [
          { say: "And what's sold in there?", to: "wall" },
          BYE ] },
        wall: { say: "Ah. Well. That's the thing. Tap any one of them, down that long wall, go on, with your nail. You'd swear it was forty swords. It's one note. It's all the one note.", set: "smithMarks", choices: [
          { say: "Why?", to: "note" },
          BYE ] },
        note: { say: "Because it came out of the one cart. My father's. Ask me something easier.", choices: [
          { say: "What was in the cart?", to: "cart" },
          BYE ] },
        bells: { say: "To keep my ear in. That's iron, that's good iron, that's iron that's been lied to. The littlest is the Hall's bell, near enough. My father cast it so I'd know which way the square was.", choices: [ BYE ] },
        father: { say: "It was his father's. You'd not have liked him. He could tell you to the ounce what was in a pot, and he couldn't tell you what was the matter. He went up when I was nine. He was gone four days, and he came down very polite.", choices: [
          { say: "Polite?", to: "polite" },
          { say: "What was in the cart?", to: "cart" },
          BYE ] },
        polite: { say: "He'd never been polite before. He thanked my mother for the soup. She cried. She said, whatever's happened to you, stop it.", choices: [
          { say: "What was in the cart?", to: "cart" },
          BYE ] },
        cart: { say: "Iron, dear. ... It rang, coming over the bridge. I could still see a little, then, but I didn't need to. A load of bar goes clunk. This was singing. He wrote it all down after. It's on his desk, second floor, and I can't read it, and Brannoc won't. The door isn't locked. It's only shut.", set: "smithCartAsk", choices: [
          { say: "I'll read it.", to: "read" },
          BYE ] },
        read: { say: "Will you? Then don't tell me what it says. I've got it by heart from the once. Tell me if he presses hard with the pen. I always wanted to know if he pressed hard.", choices: [
          { say: "He does. It's gone through the page.", to: "hard", if: "smithCart" },
          BYE ] },
        hard: { say: "... Does he. Well. The old goat. Thank you, dear. Leave me your knife, and I'll do it for nothing.", choices: [ BYE ] },
        candle: { say: "I do. Every night, about ten. It's no use to me, and it's none to him. But somebody might look up from the quay and think, there's someone sat up late over his work. I like them to think that.", choices: [ BYE ] },
        night: { say: "I know. I hear it through the bedpost. She's better than he is, you know. She's better than my father was. She hits it as though she'd met it before. It's that I don't care for.", choices: [
          { say: "Should somebody stop her?", to: "stop" },
          BYE ] },
        stop: { say: "Somebody should have stopped all of them. But it's a very old habit, in this town, going to see what's making the noise.", choices: [ BYE ] },
      },
    },
    "smith-nerea": {
      name: "A woman, looking at the long wall",
      names: [["smithIker", "Nerea"]],
      start: "hi",
      nodes: {
        hi: { say: "I'm not buying. He knows I'm not buying. I only like to see if it's gone.", when: [
          ["smithSoldDay", "It's gone. I counted along the pegs and it was gone, and there was somebody else's name chalked up. Yours, he told me. ... I didn't know what I'd do. It turns out I sit down."],
          ["smithSold", "You'll go careful. I don't mean slow. He was never slow. Careful."],
          ["smithIker", "Still there. Fourth along. Good evening to you."],
        ], choices: [
          { say: "If what's gone?", to: "what", unless: ["smithIker"] },
          { say: "Do you want it to be sold?", to: "want", if: "smithIker", unless: ["smithSold", "smithSoldDay"] },
          { say: "I'm going up soon.", to: "up", if: "smithSoldDay" },
          BYE ] },
        what: { say: "That one. The fourth along. It was my Iker's. A Warden brought it down in the cart at midsummer, and Brannoc took the notch out of it, and hung it up. He offered it me. What would I do with a sword? I'd cut myself.", set: "smithIker", choices: [
          { say: "Then why come every night?", to: "why" },
          { say: "I'm sorry.", to: "sorry" } ] },
        sorry: { say: "Everyone is. It's a sorry sort of town. They're good about it.", choices: [ BYE ] },
        why: { say: "Because it's on a wall. It's just sat there. He never sat anywhere. And one day somebody'll take it down, and it'll be going up those stairs again on somebody's hip, and I can't make out if that's the worst thing I can think of or the best.", choices: [
          { say: "I could take it up with me.", to: "take", set: "smithSold" },
          { say: "I hope it stays.", to: "stays" },
          BYE ] },
        want: { say: "Some nights I pray for it. Some nights I stand in front of it, so nobody'll see it's good.", choices: [
          { say: "I could take it up with me.", to: "take", set: "smithSold" },
          BYE ] },
        take: { say: "Would you? You'd really carry it? ... It pulls to the left. He always said. You'll want to know that. If there's anybody up there, if there's anything of anybody. You needn't say anything. Only let them see it.", choices: [ { say: "I'll let them see it.", end: true } ] },
        stays: { say: "So do I. I hope it's there tomorrow. I hope it isn't. Good night, love.", choices: [ BYE ] },
        up: { say: "Then I'll tell you what I told him. Eat something first. And when you've gone as far as you said you'd go, that's far enough. He laughed. You could do me the kindness of not laughing.", choices: [ BYE ] },
      },
    },
    "smith-collier": {
      name: "The charcoal man",
      start: "hi",
      nodes: {
        hi: { say: "Twelve sacks. They'll say it was ten. It was twelve.", choices: [
          { say: "You start early.", to: "early" },
          { say: "Is it all for this forge?", to: "all" },
          BYE ] },
        early: { say: "I start late. Three days a stack burns, and you sit up with it the whole of the time, because the minute you look away it's a bonfire. This is me on my way to bed.", choices: [ BYE ] },
        all: { say: "Same twelve since my father had the round. And I'll tell you what's odd, with that fire, day and night, at that heat? It ought to be thirty. I've never said anything. You don't tell a man he's not using enough of what you sell.", set: "smithWarm", choices: [
          { say: "Where does the rest of the heat come from?", to: "rest" },
          BYE ] },
        rest: { say: "I sell charcoal, friend. I don't sell opinions. Up, more like, wouldn't you say? You feel that floor?", choices: [ BYE ] },
      },
    },
    "smith-warden": {
      name: "A Warden, with an armful",
      start: "hi",
      nodes: {
        hi: { say: "Not for touching. Three spears to be straightened, and what was on the stair this morning's in the cart, under the blanket.", choices: [
          { say: "What was on the stair?", to: "stair" },
          { say: "Do you always bring them here?", to: "here" },
          BYE ] },
        stair: { say: "Two swords and an axe. Laid out side by side on the bottom step, points to the wall. Neat. They're always neat. No, I don't know who. I've sat up for it. You blink, and there they are.", set: "smithMarks", choices: [
          { say: "And whoever carried them?", to: "whoever" },
          BYE ] },
        whoever: { say: "If you find out, we've a form for it.", choices: [ BYE ] },
        here: { say: "It's where they're from. Turn any of them over. Three generations of Wardens have been carting these the same two hundred yards. My mother said it was the nearest thing we had to a harvest.", choices: [ BYE ] },
      },
    },
    // ---- things looked at (Tale.add)
    "thing-daybook": {
      name: "The day book",
      start: "hi",
      nodes: {
        hi: { say: "Two columns, out and in. Under 'out' there is a name and what they took. Under 'in' there is only a date.", set: "smithMarks", choices: [
          { say: "Turn back a few pages.", to: "back" },
          { say: "Look at the last line.", to: "last" },
          { say: "Close it.", end: true } ] },
        back: { say: "The same swords, over and over, by their pegs. The third peg: Arrats, a mason. The third peg: Lide, no trade given. The third peg: Someone's boy. No 'in' is blank. Not on any page. It takes a while to see what is wrong with that.", choices: [
          { say: "Look at the last line.", to: "last" },
          { say: "Close it.", end: true } ] },
        last: { say: "The last line has the date already, and room left for a name.", when: [
          ["smithSold", "The last line is in fresh ink. Long wall, fourth along. Your name, spelled nearly right. There's nothing under 'in'. Someone has put the pen down beside it, ready."],
        ], choices: [
          { say: "Turn back a few pages.", to: "back" },
          { say: "Close it.", end: true } ] },
      },
    },
    "thing-master": {
      name: "The old master's book",
      start: "hi",
      nodes: {
        hi: { say: "A heavy hand; the pen has gone through the paper in places. 'Past the first deck, a door I took for a wall. A forge. The fire was in. I called out. I put my palm to the anvil and it was warm as a loaf.'", set: "smithStamp", choices: [
          { say: "Read on.", to: "rack" },
          { say: "Look at the stamp beside it.", to: "stamp" },
          { say: "Leave it.", end: true } ] },
        rack: { say: "'Along the wall, a rack. Four hundred and eleven, all finished, all good. I took one down to see whose work it was. Then I took down the rest. They are ours. Our mark, my own punch with the chip in it. I have been thirty years a smith. I have not made four hundred blades.'", set: "smithCart", choices: [
          { say: "Read on.", to: "names" },
          { say: "Leave it.", end: true } ] },
        names: { say: "'There is a name on each tang. I knew eleven of them. I sold them theirs. I am taking all of it down and it is going in the fire, and what is made of it I will sell, for I have a child to feed. I will not read the names out. I have read them.'", choices: [
          { say: "Turn the page.", to: "end" },
          { say: "Leave it.", end: true } ] },
        end: { say: "The last leaf has one line. 'All melted but one. It has a mark I don't know. I will keep it by for whoever comes to claim it.'", set: "smithBarKnown", choices: [
          { say: "Leave it.", end: true } ] },
        stamp: { say: "A steel punch, the shop's mark cut backwards in its face: three strokes under a bar, in a ring. One corner is chipped. The same as over the door.", choices: [
          { say: "Read the book.", to: "rack" },
          { say: "Leave it.", end: true } ] },
      },
    },
    "thing-drawings": {
      name: "Forty swords",
      start: "hi",
      nodes: {
        hi: { say: "It is one sword, drawn again and again. In the early ones she is looking for it. In the late ones she isn't. Each has a mark in the corner, a ring with three strokes in it and no bar over them, and beside the first: 'mine??'", set: "smithDraw", choices: [
          { say: "Leave them.", end: true } ] },
      },
    },
    "thing-bar": {
      name: "In the cradle",
      start: "hi",
      nodes: {
        hi: { say: "A bar as long as your arm, the colour of a new penny, and no rust on it at all. It has been worked at one end. It is a little warmer than the room. Near the middle somebody has struck a mark, long ago, and the edges of it have worn soft: a ring, three strokes.", set: ["smithBar", "smithRing"], when: [
          ["smithDoneDay", "Empty, but for the cloth. There is a dent in the linen where it lay, longer than the bar ever was. About the length of a sword."],
          [["smithToldDay"], "Empty. The cloth has been folded in four."],
          [["smithQuitDay"], "Empty. The cloth is gone as well. She has left the stool, and swept."],
        ], choices: [
          { say: "Touch it.", to: "touch", unless: OVER },
          { say: "Leave it.", end: true } ] },
        touch: { say: "It hums. Very low, and not for long, the way a glass does when somebody in another room has sung the right note.", choices: [
          { say: "Leave it.", end: true } ] },
      },
    },
    "thing-face": {
      name: "The mouth in the wall",
      start: "hi",
      nodes: {
        hi: { say: "A face as wide as a cart, older than the house and the quay and very likely the canal. The coals sit between its teeth. There is no ash. There is no flue. You have stood here some time now and none of them has moved.", set: "smithWarm", choices: [
          { say: "Look for who feeds it.", to: "feeds" },
          { say: "Step back.", end: true } ] },
        feeds: { say: "No shovel, no basket, no black on the floor. Under its lip there is a groove, worn by hands. A great many hands. The stone in front has been knelt on.", choices: [
          { say: "Step back.", end: true } ] },
      },
    },
  };
  // (Nahia come upon in the cellar, one to four in the morning: the same talk, begun otherwise)
  const nahia = scripts["smith-nahia"].nodes;
  scripts["smith-nahia-under"] = { name: "Nahia, in the cellar", start: "found", nodes: {
    found: { say: "Oh! ... Shut your mouth and shut the door. In that order. ... Well. You've heard it, then. Did it sound right? The third blow, the one after the turn. Was it flat?", set: ["smithNahia", "smithRing"], when: [
      ["smithDone", "It only wants the edge. Hold that candle. No. Higher. ... There. Look at it. Look at it."],
      ["smithQuit", "I only came down to say goodbye to it. Is that stupid? It's a bar of iron."],
      ["smithTold", "One more night. I've a feeling I've only the one more night, and I don't know why. Do you?"],
      ["smithNahia", "You trod on the third step. I heard you. Mind the wall, it's hotter than it looks."],
    ], choices: [
      { say: "It sounded fine.", to: "fine", unless: ["smithDrop", ...SET], set: "smithDrop" },
      { say: "A little flat.", to: "flat", unless: ["smithDrop", ...SET], set: "smithDrop" },
      { say: "What is that thing in the wall?", to: "wall" },
      { say: "What are you making?", to: "making", unless: [...SET, ...OVER] },
      BYE ] },
    fine: { say: "It was flat. But you're kind.", choices: [ { say: "What are you making?", to: "making" }, BYE ] },
    flat: { say: "It was, wasn't it! It was. Nobody ever tells me.", choices: [ { say: "What are you making?", to: "making" }, BYE ] },
    wall: { say: "I don't know. It was a street, all this, before it was a cellar. It had doors. That was some sort of an oven, or some sort of a church. I've never put a thing in it. It's never gone down. I used to say good evening to it, and then one night I thought, what if that's rude.", set: "smithWarm", choices: [
      { say: "What are you making?", to: "making", unless: [...SET, ...OVER] },
      BYE ] },
    ...Object.fromEntries(["making", "finish", "already", "flaw", "from", "finished", "finish2", "quit"].map((k) => [k, nahia[k]])),
  } };
  window.Talk.add(scripts, {
    "smith-nahia": { shaken: "Put your hands in your armpits. I'm serious. It works.", hollow: "You've got the look the iron gets when it's been in too long.", cruel: "I swing twelve pounds for a living. Just so that's been said.", hungry: "Brannoc. Brannoc? Somebody for you.", ruthless: "I know that sort of tired. Not from hammering, though.", kind: "You've a nice way of standing about. Most people get in the light." },
    "smith-tobin": { shaken: "You can hold the cat. It helps. It doesn't like it but it helps.", hollow: "Are you all right? You were looking at the fire like it was a long way off.", cruel: "I'm not supposed to talk to people when I'm blowing.", hungry: "I've got to go and... coal.", ruthless: "Did you really? How many? No, don't. Did you really, though?", kind: "You can have a nail if you like. I've got a hundred and eleven." },
    "smith-ysolt": { shaken: "You're rattling, dear. Sit. It's only a stone, it won't mind.", hollow: "There's an echo on you. I'd get that seen to.", cruel: "I may be blind but I'm the one with the sharp things.", hungry: "No, I don't think so. Off you go.", ruthless: "That blade's been busy. It's gone sour at the edge.", kind: "You've a light step for somebody carrying so much." },
  });

  // ---- what there is to look at, and to overhear (at the anvil, at the table: who by where they are)
  const BR = ["keeper-smith", "Brannoc"], TO = ["smith-tobin", "Tobin"], NE = ["smith-nerea", "A woman"], CO = ["smith-collier", "The charcoal man"], WA = ["smith-warden", "A Warden"];
  window.Tale.add({
    things: [
      { key: "thing-daybook", at: [35.05, G + 1.0, 203.9], name: "read the day book" },
      { key: "thing-master", at: [35.85, F2 + 0.78, 203.4], name: "read the old master's book", busy: ["masterDesk"] },
      { key: "thing-drawings", at: [34.97, F2 + 1.5, 198.85], name: "look at the drawings", busy: ["draw"] },
      { key: "thing-bar", at: [32.1, C + 0.46, 218.3], name: "look at what is in the cradle" },
      { key: "thing-face", at: [37.35, C + 0.9, 216.0], name: "look into the mouth" },
    ],
    dawns: { smithTold: "smithToldDay", smithQuit: "smithQuitDay", smithDone: "smithDoneDay", smithSold: "smithSoldDay" },
    heard: [
      { id: "smith-point", who: [["bellows", "Brannoc"], ["anvil", "Nahia"]], if: "smithDoneDay", lines: [[0, "You're hitting it late."], [1, "I'm hitting it when I like."], [0, "Aye. ... Aye, you are."]] },
      { id: "smith-chair", who: [["chairNE", "Brannoc"], ["chairSE", "Tobin"]], if: "smithToldDay", lines: [[1, "Shall I put the fourth plate back?"], [0, "Leave it out."], [1, "She took the good sledge."], [0, "I know what she took. Eat."]] },
      { id: "smith-plain", who: [["anvil", "Brannoc"], ["sledge", "Nahia"]], if: "smithQuitDay", lines: [[1, "This is horrible iron."], [0, "It's honest."], [1, "It's horrible, though."], [0, "Oh, it's horrible. Hit it."]] },
      { id: "smith-gone", who: [NE, BR], if: "smithSold", lines: [[1, "It's going up, then."], [0, "It's going up."], [1, "They looked a decent pair of hands."], [0, "They were all decent hands, Brannoc."]] },
      { id: "smith-evening", who: [NE, BR], unless: ["smithSold"], lines: [[1, "Evening, Nerea."], [0, "Evening. Nobody's been?"], [1, "A fellow looked at it. I told him it pulled to the left."], [0, "You're a good man. You're a terrible shopkeeper."]] },
      { id: "smith-yawn", who: [["anvil", "Brannoc"], ["sledge", "Nahia"]], unless: OVER, set: "smithRing", lines: [[0, "You're slow today."], [1, "I'm not slow."], [0, "You're a hair slow. Didn't you sleep?"], [1, "Did you?"], [0, "... Turn it. Again."]] },
      { id: "smith-twelve", who: [CO, TO], set: "smithWarm", lines: [[0, "Twelve."], [1, "I make it ten."], [0, "Then make it twice more. Here, boy, does this floor never get cold?"], [1, "I'm not to say."], [0, "Ha! Who told you not to say?"], [1, "Nobody. I just thought it."]] },
      { id: "smith-stairfoot", who: [WA, BR], set: "smithMarks", lines: [[0, "Two swords and an axe. Bottom step, same as ever."], [1, "Whose?"], [0, "Yours."], [1, "I know mine. Whose were they?"], [0, "You've the book, smith. I've only the cart."]] },
      { id: "smith-soup", who: [["chairNW", "Ysolt"], ["chairSW", "Nahia"]], unless: OVER, set: "smithRing", lines: [[0, "Your hands are warm, for somebody just out of bed."], [1, "I sat by the fire."], [0, "Which one, dear?"], [1, "... Pass the bread, Ysolt."]] },
      { id: "smith-nailed", who: [["chairSE", "Tobin"], ["chairNW", "Ysolt"]], lines: [[0, "Listen to this one. ... Is it good?"], [1, "It's a nail that wants to be a hook."], [0, "It is a hook."], [1, "Then it's got what it wanted. Eat up."]] },
      { id: "smith-crust", who: [["chairSE", "Tobin"], ["chairNE", "Brannoc"]], lines: [[0, "Why does he get the first bit? He's stone."], [1, "He was here before the bread was."], [0, "He never eats it, though. It's the cat eats it."], [1, "And has that cat ever been cold?"]] },
      { id: "smith-looking", who: [["wall0", "A climber"], ["wall2", "Another"]], lines: [[0, "They've all somebody's name rubbed out over them."], [1, "It's a second-hand shop. What did you expect?"], [0, "Luck, I suppose."]] },
    ],
  });
})();
