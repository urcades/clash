// How hard the page works the machine. Left alone, a page draws as often as
// the screen can show (120 times a second on a MacBook) at every one of its
// pixels, so the graphics card never rests: a hot laptop and a short battery.
//
// Two ways, picked in the Esc menu and kept in localStorage (`duel.power`):
//   cool (the default): at most 60 frames a second, drawn at most 1.5 pixels
//     to a CSS pixel; the painted filter's brush is wider than what is lost
//   full: every frame and every pixel the screen has, as it was
// In both, while the game is not what you are looking at (the window behind
// another, the Esc menu up) it runs at 30 frames a second.
//
//   Power.mode() / Power.setMode(m) / Power.other(): "cool" or "full"
//   Power.most() → the most canvas pixels to a CSS pixel (Render.fit)
//   Power.due(state, now, easy) → whether a frame is due at `now` (ms, the
//     screen's own ticks); state { at } is the caller's, kept between calls
window.Power = (() => {
  const KEY = "duel.power";
  const FPS = { cool: 60, full: Infinity }, EASY_FPS = 30;
  const MOST = { cool: 1.5, full: Infinity };
  // A tick this much early still counts: ticks jitter, and a screen a little
  // faster than the rate asked for (75 Hz) is not to be halved.
  const EARLY = 4; // ms
  let now = "cool";
  try { if (window.localStorage.getItem(KEY) === "full") now = "full"; } catch { /* (no storage: cool) */ }

  const mode = () => now;
  const other = () => (now === "cool" ? "full" : "cool");
  function setMode(m) {
    now = m === "full" ? "full" : "cool";
    try { window.localStorage.setItem(KEY, now); } catch { /* (for this page only) */ }
  }
  const most = () => MOST[now];
  function due(state, at, easy) {
    const gap = 1000 / (easy ? Math.min(EASY_FPS, FPS[now]) : FPS[now]);
    if (at - state.at < gap - EARLY) return false;
    state.at = at;
    return true;
  }

  return { mode, other, setMode, most, due };
})();
