// Weather, slice 9: the run's weather (docs/superpowers/specs/2026-12-08-
// weather-design.md, section 11), the browser's side. The server draws it
// when a run starts and keeps it (weather.rs): its kind, the grid's rain,
// snow, fog and wind now, and the place's hour now and at the draw. The
// page is sent it as the `weather` frame whenever it changes; the grid's
// own changes carry the rain, snow, wind and fog as before, so this is
// only the hour (the sky, the light, the ring's torches, the cold's line)
// and the words for it (the death screen, the test aid). Pure.
//
//   RunWeather.KINDS, RunWeather.TIMES (the server's names)
//   RunWeather.draw(seed, odds) → the server's draw (weather::draw), the
//     same integers (BigInt): for the duel simulator
//   RunWeather.timeOf(hourCm) → the time a drawn hour is in ("dawn" ..)
//   RunWeather.name(w) → words for the weather ("heavy snow and wind",
//     "a blizzard", "clear")
//   RunWeather.toward(hour, target, dt, rate) → the page's hour moved
//     toward the server's (h a second at most, the shorter way round)
//   RunWeather.DEFAULTS (the draw's odds, as the weather.* knobs)
window.RunWeather = (() => {
  const KINDS = ["clear", "rain", "snow", "fog", "wind"];
  const TIMES = ["dawn", "day", "dusk", "night"];
  const CLEAR = 0, RAIN = 1, SNOW = 2, FOG = 3, WIND = 4;
  const WINDOWS = [[500, 700], [750, 1600], [1700, 1900], [2000, 2800]];
  const FOG_WIND = 100, GUST = [150, 850];
  const DEFAULTS = { kinds: [200, 250, 250, 150, 150], windyPm: 500, times: [150, 400, 200, 250], leastPm: 200 };
  const M64 = (1n << 64n) - 1n;

  function splitmix(st) {
    st.s = (st.s + 0x9e3779b97f4a7c15n) & M64;
    let z = st.s;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & M64;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & M64;
    return z ^ (z >> 31n);
  }
  function pick(st, weights) {
    const total = weights.reduce((a, b) => a + b, 0);
    if (total <= 0) return 0;
    let roll = Number(splitmix(st) % BigInt(total));
    for (let i = 0; i < weights.length; i++) {
      if (roll < weights[i]) return i;
      roll -= weights[i];
    }
    return 0;
  }
  const between = (st, lo, hi) => (hi <= lo ? lo : lo + Number(splitmix(st) % BigInt(hi - lo + 1)));
  function windRange(kind, windy, o) {
    if (kind === WIND) return [Math.max(o.leastPm, 300), 1000];
    if ((kind === RAIN || kind === SNOW) && windy) return [o.leastPm, 900];
    if (kind === FOG) return [0, FOG_WIND];
    return [0, o.leastPm];
  }
  // the server's draw (weather::draw), step for step
  function draw(seed, o = DEFAULTS) {
    const st = { s: (BigInt.asUintN(64, BigInt(seed)) ^ 0x5745415448455209n) & M64 };
    const kind = pick(st, o.kinds);
    const windy = (kind === RAIN || kind === SNOW) && Number(splitmix(st) % 1000n) < o.windyPm;
    const strength = between(st, o.leastPm, 1000);
    const [wlo, whi] = windRange(kind, windy, o);
    const wind = between(st, wlo, whi), windDir = Number(splitmix(st) % 360n), gust = between(st, GUST[0], GUST[1]);
    const [hlo, hhi] = WINDOWS[pick(st, o.times)];
    const hour = between(st, hlo, hhi) % 2400;
    return {
      kind, windy: windy ? 1 : 0, rain: kind === RAIN ? strength : 0, snow: kind === SNOW ? strength : 0, fog: kind === FOG ? strength : 0,
      wind, windDir, gust, hourCm: hour, startCm: hour, bouts: 0, forced: 0,
    };
  }
  function timeOf(hourCm) {
    const h = ((hourCm % 2400) + 2400) % 2400;
    for (let i = 0; i < WINDOWS.length; i++) if ((h >= WINDOWS[i][0] && h <= WINDOWS[i][1]) || (h + 2400 >= WINDOWS[i][0] && h + 2400 <= WINDOWS[i][1])) return TIMES[i];
    return h < 750 ? "dawn" : h < 1700 ? "day" : "dusk";
  }
  const strength = (pm) => (pm < 400 ? "light" : pm < 750 ? "steady" : "heavy");
  function name(w) {
    if (!w) return "";
    const parts = [];
    let windSaid = false;
    if (w.snow > 0 && w.snow >= 600 && w.wind >= 600) { parts.push("a blizzard"); windSaid = true; }
    else if (w.snow > 0) parts.push(`${strength(w.snow)} snow`);
    if (w.rain > 0) parts.push(`${strength(w.rain)} rain`);
    if (w.fog > 0) parts.push(w.fog < 400 ? "a thin fog" : w.fog < 750 ? "fog" : "a thick fog");
    if (!windSaid && w.wind >= 300) parts.push(parts.length ? (w.wind >= 800 ? "a gale" : "wind") : w.wind < 450 ? "a breeze" : w.wind < 800 ? "a strong wind" : "a gale");
    return parts.length ? parts.join(" and ") : "clear";
  }
  function toward(hour, target, dt, rate) {
    const d = (((target - hour) % 24) + 36) % 24 - 12;
    const most = rate * dt;
    if (Math.abs(d) <= most) return ((target % 24) + 24) % 24;
    return (((hour + Math.sign(d) * most) % 24) + 24) % 24;
  }
  return { KINDS, TIMES, CLEAR, RAIN, SNOW, FOG, WIND, DEFAULTS, draw, timeOf, name, toward };
})();
