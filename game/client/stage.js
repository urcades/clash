// Blood, slice 1: what blood loss does to a body in the browser, from the
// server's `blood` frame (each body's blood left, thousandths of full).
// Never a meter or a number: the skin pales, a woozy body is slower, cannot
// run or dash, holds less wind and sways, and the player's view darkens and
// closes in from the edges. Faint and dead come from the server (its `down`
// row through the caps); this only draws the way there. Pure functions.
//
// The lines are the server's `bleed.woozy_pm` and `bleed.faint_pm` (tuning,
// thousandths of these thousandths). An undead body (the ` menu) bleeds and
// pales but is never woozy.
window.Stage = (() => {
  const FINE = 0, WOOZY = 1, FAINT = 2;
  // At the faint line a woozy body moves at this share of its walk, its
  // wind store is this share of what its lungs give, and its view keeps
  // this much of its middle clear.
  const SLOW = 0.55, WIND = 0.45, CLEAR = 0.25;
  // The sway: a slow roll of the view (radians at the faint line) and its
  // rate (Hz).
  const SWAY = 0.07, SWAY_HZ = 0.3;
  // How far the skin goes toward ash at no blood left.
  const PALLOR = 0.6;

  // The lines in thousandths of full, from the tuning values (`bleed.*`).
  const knobs = (values) => {
    const v = (k, d) => (values && Number.isFinite(values[k]) ? values[k] / 1000 : d);
    return { woozy: v("bleed.woozy_pm", 600), faint: v("bleed.faint_pm", 250) };
  };
  const DEFAULTS = { woozy: 600, faint: 250 };

  // FINE, WOOZY or FAINT for blood left `pm` (unknown: fine).
  function of(pm, k = DEFAULTS, undead = false) {
    if (!Number.isFinite(pm) || undead) return FINE;
    if (pm <= k.faint) return FAINT;
    return pm < k.woozy ? WOOZY : FINE;
  }

  // How deep into woozy, 0 at the woozy line to 1 at the faint line (0 when
  // fine or undead).
  function depth(pm, k = DEFAULTS, undead = false) {
    if (!Number.isFinite(pm) || undead || pm >= k.woozy) return 0;
    const span = Math.max(1, k.woozy - k.faint);
    return Math.min(1, Math.max(0, (k.woozy - pm) / span));
  }

  // The skin's pallor, 0 full to PALLOR at none: continuous with blood lost
  // (Voxels' `look.pale`).
  const pallor = (pm) => (Number.isFinite(pm) ? PALLOR * Math.min(1, Math.max(0, (1000 - pm) / 1000)) : 0);

  // The lungs a woozy body's wind store is counted from (Wind.setLungs):
  // `lungPm` lowered toward WIND of it at the faint line.
  const lungs = (lungPm, d) => Math.round(lungPm * (1 - (1 - WIND) * Math.min(1, Math.max(0, d))));

  // A movement sample for a woozy body at depth `d`: no run, no dash, no
  // jump, and slower than its walk (`walk`, m/s) toward SLOW of it.
  function moveInput(sample, d, walk) {
    if (!(d > 0)) return sample;
    const cap = walk * (1 - (1 - SLOW) * Math.min(1, d));
    const was = sample.cap === undefined ? Infinity : sample.cap;
    return { ...sample, walk: true, boost: null, jump: false, cap: Math.min(was, cap) };
  }

  // The sway at time `t` (s) for depth `d`: a roll (radians) and a small
  // drift of the yaw.
  function sway(t, d) {
    if (!(d > 0)) return { roll: 0, yaw: 0 };
    const a = SWAY * Math.min(1, d);
    return { roll: a * Math.sin(2 * Math.PI * SWAY_HZ * t), yaw: 0.4 * a * Math.sin(2 * Math.PI * SWAY_HZ * 0.62 * t + 1.3) };
  }

  // The player's closing view at depth `d`: how dark the edges are (0..1)
  // and how much of the middle stays clear (1 all, CLEAR at the line).
  function vignette(d) {
    if (!(d > 0)) return null;
    const x = Math.min(1, d);
    return { dark: 0.35 + 0.6 * x, clear: 1 - (1 - CLEAR) * x };
  }

  // Whether the browser should pulse: some body still alive has an open
  // wound that drains (Net's wounds map; `alive(body)`).
  function bleeding(wounds, alive) {
    for (const w of wounds.values()) if (w.drain > 0 && (w.body === 1 || w.body === 2) && alive(w.body)) return true;
    return false;
  }

  return { FINE, WOOZY, FAINT, DEFAULTS, knobs, of, depth, pallor, lungs, moveInput, sway, vignette, bleeding };
})();
