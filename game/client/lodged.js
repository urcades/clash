// The bow, slice 3: arrows lodged in a body, in the browser. Pure.
//
// The server holds the rules (game/src/lodged.rs): an arrow plugs the wound
// it made (a step lower, not wrapped: the wounds frame's `plugged`), a hand
// with one in it cannot grasp (its caps), an arm's blows and guard are
// weaker and draw no bow. Here: the limp (an arrow in a thigh or shin: the
// walk at `lodged.leg_pm` of its pace, no run or dash; both legs half that
// again), for both bodies by one rule, and the pull (plain E held, no
// click: `pull 1`, then `pull-done 1 <x> <z>` once `lodged.pull_ms` has
// passed, `pull-stop 1` when E is let go or an attack or block abandons
// it), whose costs are wrapping's: a slow walk, no run, dash or jump.
// Arrows are Net's `arrows` map: arrow → { kind "lodged", body, part, cell,
// dir } and others.
window.Lodged = (() => {
  // the server's part indices (game/src/anatomy.rs)
  const UPPER_LEFT_ARM = 4, LOWER_LEFT_ARM = 5, LEFT_HAND = 6, LEFT_FINGERS = 7;
  const UPPER_RIGHT_ARM = 8, LOWER_RIGHT_ARM = 9, RIGHT_HAND = 10, RIGHT_FINGERS = 11;
  const LEFT_LEG = 12, RIGHT_LEG = 14;

  // The hand an arrow in `part` stops grasping (0 left, 1 right), the arm
  // it weakens (an upper arm or forearm), the leg it lames; null.
  const handOf = (p) => (p === LEFT_HAND || p === LEFT_FINGERS ? 0 : p === RIGHT_HAND || p === RIGHT_FINGERS ? 1 : null);
  const armOf = (p) => (p === UPPER_LEFT_ARM || p === LOWER_LEFT_ARM ? 0 : p === UPPER_RIGHT_ARM || p === LOWER_RIGHT_ARM ? 1 : null);
  const legOf = (p) => (p === LEFT_LEG ? 0 : p === RIGHT_LEG ? 1 : null);
  // The arm a part is on, hand and fingers too (the reach rule: a hand
  // does not reach its own arm); null off the arms.
  const sideOf = (p) => (handOf(p) !== null ? handOf(p) : armOf(p));

  function knobs(values) {
    const v = (k, d) => (values && Number.isFinite(values[k]) ? values[k] : d);
    return { legPm: v("lodged.leg_pm", 600), armPm: v("lodged.arm_pm", 600), pullMs: v("lodged.pull_ms", 1500000) / 1000, walkPm: v("bandage.walk_pm", 400000) / 1000 };
  }

  // The arrows lodged in body `body`: [{ arrow, part, cell, dir }].
  function inBody(arrows, body) {
    const out = [];
    for (const [arrow, a] of arrows || []) if (a && a.kind === "lodged" && a.body === body) out.push({ arrow, part: a.part, cell: a.cell, dir: a.dir });
    return out;
  }

  // How many of body `body`'s legs have an arrow in them, 0..2.
  function legs(arrows, body) {
    const lame = new Set();
    for (const a of inBody(arrows, body)) if (legOf(a.part) !== null) lame.add(legOf(a.part));
    return lame.size;
  }

  // Whether an arrow is in either of `body`'s arms (it draws no bow).
  const armHindered = (arrows, body) => inBody(arrows, body).some((a) => armOf(a.part) !== null);

  // The most a body with `n` lame legs walks, m/s, of its walk `walk`
  // (`legPm` thousandths; both legs half that again); null with none.
  function limpCap(walk, n, legPm = 600) {
    if (!(n > 0)) return null;
    return (walk * legPm) / 1000 * (n >= 2 ? 0.5 : 1);
  }

  // A movement sample limping on `n` legs: no run, no dash, and at most
  // limpCap. The sample itself with none.
  function moveInput(sample, walk, n, legPm = 600) {
    const cap = limpCap(walk, n, legPm);
    if (cap === null) return sample;
    const was = sample.cap === undefined ? Infinity : sample.cap;
    return { ...sample, walk: true, boost: null, cap: Math.min(was, cap) };
  }

  // Whether body `body` can pull an arrow out of itself: one is in it that
  // a working hand (`grasp`: { left, right }) reaches.
  function pullable(arrows, body, grasp) {
    const g = [!!(grasp && grasp.left), !!(grasp && grasp.right)];
    return inBody(arrows, body).some((a) => {
      const side = sideOf(a.part);
      return side === null ? g[0] || g[1] : g[1 - side];
    });
  }

  // Whether an arrow's voxels (the browser's item cells) are a snapped
  // head: some, and none on its nock's row.
  const snapped = (cells) => !!cells && cells.length > 0 && !cells.some((c) => c.y === 0);

  // (`spent`: a pull finished and E is still held: one arrow a hold)
  const create = () => ({ since: null, spent: false });

  // One frame of the pull: `held` (E down, no click), `can` (pullable, not
  // locked), `abandon` (an attack or block), `now` (ms), `ms` (pullMs),
  // `drop` ([x, z] mm: where the arrow lies if no quiver takes it), `pick`
  // (the TAB doll, bodies 5: the arrow's item held on, else undefined: the
  // server's choice). The line to send now or null; `p.since` is set while
  // pulling; a changed pick stops the pull.
  function frame(p, { held, can, abandon, now, ms, drop, pick }) {
    if (!held) p.spent = false;
    const at = Number.isInteger(pick) ? ` ${pick}` : "";
    if (p.since !== null) {
      if (!held || abandon || !can || pick !== p.pick) { p.since = null; return "pull-stop 1"; }
      if (now - p.since >= ms) { p.since = null; p.spent = true; return `pull-done 1 ${Math.round(drop[0])} ${Math.round(drop[1])}${at}`; }
      return null;
    }
    if (held && can && !abandon && !p.spent) { p.since = now; p.pick = pick; return `pull 1${at}`; }
    return null;
  }

  // How far the pull is, 0..1 (null when not pulling).
  const progress = (p, now, ms) => (p.since === null ? null : Math.min(1, (now - p.since) / Math.max(1, ms)));

  return { handOf, armOf, legOf, sideOf, knobs, inBody, legs, armHindered, limpCap, moveInput, pullable, snapped, create, frame, progress };
})();
