// Bed and board at the inn: what is ordered at the bar and carried off in
// the left hand, where to sit down with it, and the bed for the night.
// Pure: the dishes' models, the steps of a meal and a night, and what is in
// reach; main.js's boardFrame offers them on E, and the server (`board`
// lines, game/src/board.rs) is told of a finished dish and a night slept.
//
//   Board.create() → { dish, seat, night, merry, ... } the player's
//   Board.DISHES[kind] → { name, verb, bites, hand, says }
//   Board.cells(kind, left, mm) → the dish's model cells with `left` bites left
//   Board.seatNear(spots, taken, p, reach) → the free seat or bed nearest p, or null
//   Board.bite(b, now) → "bite", "last" or null (still chewing)
//   Board.arm(angles, b, now) carries the dish in the left arm, to the mouth and back
//   Board.night(t) → { black (0..1), woken, over } t seconds after lying down
window.Board = (() => {
  const CLAY = [142, 88, 58], RIM = [170, 112, 76], BROTH = [122, 70, 34], CARROT = [206, 112, 40], LEEK = [128, 142, 74], HORN = [206, 186, 142], OAK = [112, 76, 44], IRON = [74, 74, 80], ALE = [168, 104, 36], TEA = [150, 96, 30], CUP = [104, 150, 128], FOAM = [232, 222, 196], CRUST = [160, 104, 52], CRUMB = [222, 192, 142];
  const DISHES = {
    stew: { name: "stew", verb: "eat", bites: 5, says: "Bones and patience, as she says. The heat goes all the way down." },
    ale: { name: "ale", verb: "drink", bites: 4, says: "Last month's, and it tastes of the barrel. Your hands feel further off." },
    tea: { name: "tea", verb: "drink", bites: 3, says: "Honey, and something behind the honey. Your shoulders come down." }, // (the healer's)
    bread: { name: "bread", verb: "eat", bites: 4, says: "Black bread, still warm in the middle." },
    pie: { name: "pie", verb: "eat", bites: 4, as: "stew", says: "Eel and onion, and a crust somebody took trouble over. Two people looked at it, and then at you." }, // (for those the house thinks well of, regard.js)
  };
  const BITE_MS = 1300;
  const create = () => ({ dish: null, seat: null, from: null, u: 0, bitAt: -Infinity, nightAt: null, woken: false, merry: 0, merryAt: 0 });
  // cells of `mm`: the middle of the dish's foot at 0, 0, 0
  function cells(kind, left, mm) {
    const n = (m) => Math.max(1, Math.round(m / (mm / 1000))), out = [], share = left / DISHES[kind].bites;
    const put = (x, y, z, rgb) => out.push({ part: 0, x, y, z, rgb });
    if (kind === "bread") { // (a round loaf's quarter, bitten from one end)
      const L = n(0.18), H = n(0.08), W = n(0.1), to = Math.max(2, Math.round(L * share));
      for (let x = 0; x < to; x++) for (let y = 0; y < H; y++) for (let z = 0; z < W; z++) {
        const v = (z - (W - 1) / 2) / (W / 2), h = y / H;
        if (v * v + h * h > 1.05) continue;
        put(x - (L >> 1), y, z - (W >> 1), x === to - 1 && share < 1 ? CRUMB : y === H - 1 && x % 3 === 1 ? CRUMB : CRUST);
      }
      return out;
    }
    if (kind === "pie") { // (a small round one, eaten from one side)
      const r = n(0.075), h = n(0.06);
      for (let x = -r; x <= r; x++) for (let y = 0; y < h; y++) for (let z = -r; z <= r; z++) {
        const d = Math.hypot(x, z), top = y === h - 1;
        if (d > r + 0.2 - (y === 0 ? 1 : 0) || x > -r + (2 * r + 1) * share) continue;
        const rim = d > r - 0.9, slit = top && Math.abs(z) < 1 && Math.abs(x) < r * 0.5;
        put(x, y, z, rim ? (top ? CRUST : CRUMB) : slit ? BROTH : top ? CRUMB : (x * 5 + z * 3 + 60) % 4 ? BROTH : LEEK);
      }
      return out;
    }
    const R = n(kind === "stew" ? 0.09 : kind === "tea" ? 0.045 : 0.055), H = n(kind === "stew" ? 0.08 : kind === "tea" ? 0.09 : 0.15), full = Math.round((H - 1) * share);
    for (let x = -R; x <= R; x++) for (let y = 0; y < H; y++) for (let z = -R; z <= R; z++) {
      const r = kind === "stew" ? R * (0.6 + (0.4 * (y + 1)) / H) : R, d = Math.hypot(x, z);
      if (d > r + 0.2) continue;
      const wall = d > r - 0.9 || y === 0, top = y === full && full > 0;
      if (!wall && !top) continue;
      const k = (x * 7 + z * 13 + 40) % 6;
      if (kind === "stew") put(x, y, z, wall ? (y === H - 1 ? RIM : CLAY) : k === 0 ? CARROT : k === 3 ? LEEK : BROTH);
      else if (kind === "tea") put(x, y, z, wall ? CUP : TEA);
      else put(x, y, z, wall ? (y === 1 || y === H - 2 ? IRON : OAK) : share === 1 ? FOAM : ALE);
    }
    if (kind === "stew") for (let i = 0; i < n(0.08); i++) put(Math.max(0, R - 2) + (i >> 1), H - 1 + i, 1, HORN); // (a horn spoon)
    else if (kind === "ale") for (let y = 1; y < H - 1; y++) { put(-R - 1, y, 0, OAK); if (y === 1 || y === H - 2) put(-R - 2, y, 0, OAK); } // (its handle)
    return out;
  }
  // the seat or bed nearest to p ([x, y, z], the feet) within reach, that nobody has
  function seatNear(spots, taken, p, reach) {
    let best = null;
    for (const key of Object.keys(spots)) {
      const s = spots[key];
      if (s[5] !== "sit" && s[5] !== "stool" && s[5] !== "lie") continue;
      if (Math.abs(s[2] - p[1]) > 0.7 || taken.has(key)) continue;
      const d = Math.hypot(s[1] - p[0], s[3] - p[2]);
      if (d <= reach + (s[5] === "lie" ? 0.6 : 0) && (!best || d < best.d)) best = { key, d, x: s[1], y: s[2], z: s[3], yaw: s[4], pose: s[5], rise: s[6] };
    }
    return best;
  }
  function bite(b, now) {
    if (!b.dish || now - b.bitAt < BITE_MS) return null;
    b.bitAt = now;
    b.dish.left--;
    return b.dish.left > 0 ? "bite" : "last";
  }
  // (0..1..0 over a bite: the hand to the mouth and back)
  const toMouth = (b, now) => { const t = (now - b.bitAt) / BITE_MS; return t >= 0 && t < 1 ? Math.sin(Math.PI * t) : 0; };
  function arm(a, b, now) {
    if (!b.dish) return a;
    const m = toMouth(b, now), up = a["upper-left-arm"], low = a["lower-left-arm"];
    if (up) { up[0] = 26 + 26 * m; up[1] = 4; if (up.length > 2) up[2] = 18; }
    if (low) low[0] = 78 + 42 * m;
    return a;
  }
  // the ale: 0..1, gone in about four minutes
  const MERRY_S = 240;
  const merry = (b, now) => Math.max(0, b.merry - (now - b.merryAt) / 1000 / MERRY_S);
  function drank(b, now) { b.merry = Math.min(1, merry(b, now) + 0.4); b.merryAt = now; }
  const NIGHT = { shut: 1.2, dark: 3.2, dawn: 5.2, open: 7.2 };
  function night(t) {
    const { shut, dark, dawn, open } = NIGHT;
    const black = t < shut ? 0 : t < dark ? (t - shut) / (dark - shut) : t < dawn ? 1 : Math.max(0, 1 - (t - dawn) / (open - dawn));
    return { black, woken: t >= (dark + dawn) / 2, over: t >= open };
  }
  return { create, DISHES, cells, seatNear, bite, arm, merry, drank, night, BITE_MS };
})();
