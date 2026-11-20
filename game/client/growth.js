// Stats and builds, slice 3: growth through use, the browser's share. The
// server grows muscle from the blows it judges; endurance and speed grow
// from what only the browser sees, tallied here per body and reported in
// `grow <body> <wind> <full_ms> <run_mm> <dashes>` lines (the server's
// growth::effort; it grows nothing outside a life, and holds each report
// to its most, MOST, as this does, keeping the rest for the next line).
//
//   Growth.create() → e { wind, fullMs, runMm, dashes, lastWind, lastPos, lastDashes }
//   Growth.tally(e, { wind, full, running, pos, dashes, otherAlive }, frameMs):
//     wind spent since the last frame (any fall in the store), the frame's
//     time when held at full charge (`full`), and while the other body
//     lives (`otherAlive`) the distance run on the ground (`running`, `pos`
//     in metres) and the dashes made (`dashes`, Move's running count)
//   Growth.line(body, e) → the line to send (and the tally taken out of
//     `e`), or null when nothing was done
window.Growth = (() => {
  const MOST = { wind: 3000, fullMs: 4000, runMm: 40000, dashes: 6 };
  const create = () => ({ wind: 0, fullMs: 0, runMm: 0, dashes: 0, lastWind: null, lastPos: null, lastDashes: null });
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

  function tally(e, d, frameMs) {
    const w = num(d.wind);
    if (w !== null && e.lastWind !== null && w < e.lastWind) e.wind += e.lastWind - w;
    e.lastWind = w;
    if (d.full) e.fullMs += Math.max(0, num(frameMs) || 0);
    const p = Array.isArray(d.pos) ? d.pos : null;
    if (p && e.lastPos && d.running && d.otherAlive) e.runMm += 1000 * Math.hypot(p[0] - e.lastPos[0], p[2] - e.lastPos[2]);
    e.lastPos = p ? [p[0], p[1], p[2]] : null;
    const n = num(d.dashes);
    if (n !== null && e.lastDashes !== null && n > e.lastDashes && d.otherAlive) e.dashes += n - e.lastDashes;
    e.lastDashes = n;
  }

  function line(body, e) {
    const take = (k) => {
      const v = Math.min(MOST[k], Math.floor(e[k]));
      e[k] -= v;
      return v;
    };
    const parts = [take("wind"), take("fullMs"), take("runMm"), take("dashes")];
    return parts.some((v) => v > 0) ? `grow ${body} ${parts.join(" ")}` : null;
  }

  return { MOST, create, tally, line };
})();
