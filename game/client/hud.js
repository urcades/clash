// What is drawn over the world: the reticle (where the weapon would go,
// whether it would meet the target, and where first, how charged a held
// attack is, and for a blunt weapon its head at the end of the path), the
// two logs and the after-fight report (the readout and bodies, slice 4:
// `felt` your log at the bottom left, `seen` the clone's at the top left,
// each [{ text, alpha }] as Readout.shown gives them; `report` the
// report's columns), and the swap hint at the bottom centre (`swap`: {
// text (the hint, or null), progress (0..1, E held toward it: a ring that
// fills), ring (false: no ring, the words only: nothing is offered; true
// when not given), error (a refused swap's words, or null) }). With `close` (only a
// shaft or a haft would meet the target: Cut.tooClose) the path is drawn
// thin and dim with a small "too close", and no ring, contact or head.
// In the overhead view (`view` "over") the same path is drawn, seen from
// above, but not the centre dot or the contact ring, and a held charge's
// meter rings the cursor. After a change of view its name shows at the top
// centre for a moment (`viewLabel`). `project`, `reticle`, `discRadius`,
// `chargeLook`, `wrapText` and `viewLabel` are pure; `draw` paints them
// on a 2D canvas context, in CSS pixels, clearing it first.
//
// Bits are the server's `caps` frame: part bit i is anatomy part i (`names`
// gives the ids, in that order); capability bits are GRASP_LEFT 0,
// GRASP_RIGHT 1, STAND_LEFT 2, STAND_RIGHT 3, CONSCIOUS 4, ALIVE 5.
//
// The testing bars (stage 3C, `wind.show` on): with `wind` ({ player,
// clone }: Wind records) two bars at the bottom left, the player's lowest,
// each filled to its wind and marked at its capacity (`windBars`, pure);
// without `wind`, none. A testing aid, not the game's: wind is meant to be
// read from the bodies.
window.Hud = (() => {
  const GRASP_LEFT = 0, GRASP_RIGHT = 1, STAND_LEFT = 2, STAND_RIGHT = 3, CONSCIOUS = 4, ALIVE = 5;
  const NEAR_W = 0.05; // clip w below this (metres in front of the eye) is behind or at the camera
  const RING_UNDER = 24; // px: a path shorter than this is drawn as a ring (a stab, a lunge)
  const RING_RADIUS = 7, DOT_RADIUS = 2, CONTACT_RADIUS = 6;
  const HEAD_MIN = 3, HEAD_MAX = 28; // px: the smallest and largest head disc drawn
  const PATH = "rgba(255, 244, 214, 0.9)", OUTLINE = "rgba(0, 0, 0, 0.75)";
  const CONTACT = "rgba(255, 196, 120, 1)";
  const OUT_OF_REACH = { alpha: 0.45, dash: [5, 6] }; // the path when it meets nothing
  const TOO_CLOSE = { alpha: 0.45, width: 0.75, ring: 4, text: "too close", px: 11 }; // the path when only a shaft would meet
  const TEXT = "#f2efe6", BACKING = "rgba(0, 0, 0, 0.55)";
  // a held attack's charge: the path thickens from PATH_WIDTH by up to
  // CHARGE_WIDTH and warms toward CHARGED; a meter round the centre dot
  // fills a turn, and at full charge closes into a ring with a halo
  const PATH_WIDTH = 1.5, CHARGE_WIDTH = 2.5, METER_RADIUS = 9, HALO_RADIUS = 13;
  const PALE = [255, 244, 214], CHARGED = [255, 176, 64];
  const FONT_PX = 12, LINE_PX = 16, PAD = 6, MARGIN = 10;
  // the swap hint: the bottom bar's type and grid (bar.js EDGE, ROW)
  const HINT_PX = 11, HINT_KEY_PX = 10, HINT_EDGE = 22, HINT_ROW = 22, HINT_RING = 6, HINT_GAP = 8, ERROR = "#ffb4a0";
  const HINT_TEXT = "#ece9e1", HINT_GOLD = "#e8c46a";
  const LABEL_MS = 1500, LABEL_PX = 16, LABEL_TOP = 18; // the view's name after a change
  const VIEW_NAMES = { first: "first person", third: "third person", over: "overhead" };

  // The world point `p` (metres) projected by `viewProj` (Mat, column-major)
  // to pixels of a `width` × `height` view, x right and y down: { x, y }, or
  // null when it is behind the camera.
  function project(p, viewProj, width, height) {
    const m = viewProj;
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    if (!(w > NEAR_W)) return null;
    const x = (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w;
    const y = (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w;
    return { x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height };
  }

  // The samples' blade tips (`{ tip }`, as Attack.path gives them), each
  // projected as `project` does; points behind the camera are dropped.
  // With `seeAt` (optional: world point → 0..1), each point carries `see`,
  // what it says at its tip (`draw` fades the path by it).
  function reticle(samples, viewProj, width, height, seeAt = null) {
    const out = [];
    for (const s of samples) {
      const q = project(s.tip, viewProj, width, height);
      if (!q) continue;
      if (seeAt) q.see = seeAt(s.tip);
      out.push(q);
    }
    return out;
  }

  // The radius in pixels of a disc of `radius` metres at the world point
  // `p`, seen by `viewProj` in a `width` × `height` view (from the
  // projections of `p` and of a point `radius` above it); 0 when `p` is
  // behind the camera.
  function discRadius(p, radius, viewProj, width, height) {
    const m = viewProj;
    const w0 = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15], w1 = w0 + m[7] * radius;
    if (!(w0 > NEAR_W) || !(w1 > NEAR_W)) return 0;
    const x0 = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y0 = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
    const x1 = x0 + m[4] * radius, y1 = y0 + m[5] * radius;
    return Math.hypot((x1 / w1 - x0 / w0) * width / 2, (y1 / w1 - y0 / w0) * height / 2);
  }

  // How the reticle looks for a held attack's `charge` (0..1; null when
  // none is held): the path's `width` and colour, its `glow` (0..1, how far
  // toward CHARGED), and whether the charge is `full`.
  function chargeLook(charge) {
    if (charge === null || charge === undefined) return null;
    const c = Math.min(1, Math.max(0, Number(charge) || 0));
    const rgb = PALE.map((v, k) => Math.round(v + (CHARGED[k] - v) * c));
    return { width: PATH_WIDTH + CHARGE_WIDTH * c, glow: c, color: `rgba(${rgb.join(", ")}, ${0.9 + 0.1 * c})`, full: c >= 1 };
  }

  // The view's name to show at `now` (ms) for the view `view` entered at
  // `since` (ms; null: the view never changed since the page loaded): for
  // LABEL_MS after the change, else null.
  function viewLabel(view, since, now) {
    if (since === null || since === undefined || !(now - since < LABEL_MS)) return null;
    return VIEW_NAMES[view] || null;
  }

  // The top centre's words at `now`: the view's name (as viewLabel, for the
  // view entered at `viewSince`) or the notice `note` ({ text, since }, or
  // null; as `notice`), whichever began later while both show; null when
  // neither does.
  function slot(view, viewSince, note, now) {
    const a = viewLabel(view, viewSince, now);
    const b = note ? notice(note.text, note.since, now) : null;
    if (a === null || b === null) return a === null ? b : a;
    return note.since >= viewSince ? b : a;
  }

  const length = (pts) => {
    let n = 0;
    for (let i = 1; i < pts.length; i++) n += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return n;
  };

  // Strokes the current path twice: a dark outline under a pale (or the
  // given) line.
  function stroke(ctx, width, color = PATH) {
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = width + 2;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  // (blood, slice 2, the owner) How the wrap's meter looks at `progress`
  // (0..1, the share of the wrap's time gone; null when not wrapping): the
  // charge meter's arc, in the bands' cream, with no halo (a wrap that
  // completes is done, not held).
  const WRAPPING = [236, 226, 200];
  function wrapLook(progress) {
    if (progress === null || progress === undefined) return null;
    const c = Math.min(1, Math.max(0, Number(progress) || 0));
    return { width: PATH_WIDTH, glow: c, color: `rgba(${WRAPPING.join(", ")}, 0.95)`, full: false };
  }

  // The charge meter round the centre (cx, cy): an arc from the top,
  // clockwise, the charge's share of a turn; full, a whole ring and a halo.
  function meter(ctx, cx, cy, look) {
    const top = -Math.PI / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, METER_RADIUS, top, top + 2 * Math.PI * look.glow);
    stroke(ctx, look.full ? 3 : 2, look.color);
    if (!look.full) return;
    ctx.beginPath();
    ctx.arc(cx, cy, HALO_RADIUS, top, top + 2 * Math.PI);
    ctx.globalAlpha = 0.6;
    stroke(ctx, 1, look.color);
    ctx.globalAlpha = 1;
  }

  // Clears `ctx` (a `width` × `height` CSS-pixel view; the caller sets the
  // device-pixel transform) and draws the reticle `points` (a thin line, or
  // a small ring at its end when shorter than RING_UNDER px): solid when the
  // swing would meet the target (`reach`), with a ring at the first contact
  // (`contact`, pixels, or null), else dimmed and dashed; then a centre dot,
  // and the logs (`felt`, `seen`) and the report (`report`) as the header says. With a
  // held attack's `charge` (0..1, else null or missing), the path looks as
  // `chargeLook` says and the charge meter rings the centre dot. With
  // `head` ({ x, y } the blunt weapon's head's middle where the path ends,
  // pixels, and r its radius there; or null or missing), a line path ends
  // in a filled disc there of that radius (HEAD_MIN..HEAD_MAX px), dimmed
  // with the path when out of reach; a ring path (a thrust) stays a ring.
  // With `view` "over" (overhead) the centre dot and the contact ring are
  // not drawn, and the charge meter rings `cursor` ({ x, y } CSS px, or
  // null: the centre). `label` (a string, or null): drawn at the top centre.
  // A point of the path, `contact` and `head` may carry `see` (0..1: how
  // much of it the eyes see there, 1 when missing): the path is then drawn a
  // segment at a time, each at the lesser `see` of its ends (not at all at
  // 0), and the ring, the contact ring and the head disc at their own.
  // The testing bars' places (CSS px) for `wind` ({ player, clone }, Wind
  // records; either may be missing) on a `size` ({ width, height }) canvas:
  // [{ x, y, w, h, fill, mark, name }], the player's first and lowest;
  // `fill` its wind and `mark` its capacity, each against a whole body's
  // 1000 (0..1); `name` the label drawn over it.
  const BAR_W = 160, BAR_H = 8, BAR_GAP = 14, BAR_WHOLE = 1000;
  const BAR_NAMES = ["you", "clone"];
  function windBars(wind, size) {
    const out = [], share = (v) => Math.min(1, Math.max(0, (Number(v) || 0) / BAR_WHOLE));
    const h = Number(size && size.height) || 0;
    [wind && wind.player, wind && wind.clone].forEach((w, i) => {
      if (!w) return;
      out.push({ x: MARGIN, y: h - MARGIN - BAR_H - i * (BAR_H + BAR_GAP), w: BAR_W, h: BAR_H, fill: share(w.wind), mark: share(w.capacity), name: BAR_NAMES[i] });
    });
    return out;
  }
  function windDraw(ctx, bars) {
    ctx.font = `${FONT_PX - 2}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textBaseline = "bottom";
    for (const b of bars) {
      ctx.fillStyle = BACKING;
      ctx.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
      ctx.fillStyle = PATH;
      ctx.fillRect(b.x, b.y, b.w * b.fill, b.h);
      ctx.fillStyle = CONTACT;
      ctx.fillRect(b.x + b.w * b.mark - 1, b.y - 3, 2, b.h + 6);
      ctx.fillStyle = TEXT;
      ctx.fillText(b.name || "", b.x, b.y - 3);
    }
  }

  // (Ranged aiming, 2026-12-08) The crosshair at (x, y) for `cross` ({ red
  // (it is on a body), tick (0..1: a hit's mark fading), gap (px more
  // between the arms: the kick) }): four short arms round the centre dot,
  // outlined, red over a body; a hit draws a small X outside them.
  const CROSS_GAP = 4, CROSS_LEN = 8, TICK_IN = 9, TICK_OUT = 15;
  const CROSS_RED = "rgba(255, 70, 50, 0.95)", TICK = "rgba(255, 255, 255, ";
  function crosshair(ctx, x, y, { red = false, tick = 0, gap = 0 }) {
    const g = CROSS_GAP + Math.max(0, Math.min(20, gap)), arms = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const line = (w, style) => {
      ctx.lineWidth = w;
      ctx.strokeStyle = style;
      ctx.beginPath();
      for (const [dx, dy] of arms) { ctx.moveTo(x + dx * g, y + dy * g); ctx.lineTo(x + dx * (g + CROSS_LEN), y + dy * (g + CROSS_LEN)); }
      ctx.stroke();
    };
    line(3.5, OUTLINE);
    line(1.5, red ? CROSS_RED : PATH);
    if (tick > 0) {
      ctx.beginPath();
      for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { ctx.moveTo(x + dx * TICK_IN, y + dy * TICK_IN); ctx.lineTo(x + dx * TICK_OUT, y + dy * TICK_OUT); }
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = `rgba(0, 0, 0, ${0.75 * tick})`;
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = TICK + tick + ")";
      ctx.stroke();
    }
  }

  // Blood, slice 1: a woozy player's view closing in from the edges
  // (Stage.vignette's { dark, clear }): black at the edges by `dark`, the
  // middle `clear` of the half-diagonal untouched.
  function vignette(ctx, width, height, v) {
    if (!v || !(v.dark > 0) || typeof ctx.createRadialGradient !== "function") return;
    const cx = width / 2, cy = height / 2, r = Math.hypot(cx, cy);
    const g = ctx.createRadialGradient(cx, cy, r * Math.max(0, Math.min(1, v.clear)) * 0.6, cx, cy, r);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(0,0,0,${Math.min(1, v.dark)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }

  // (blood, slice 2) With `wrap` (0..1 while the player wraps, else null)
  // the wrap's meter rings the same place the charge meter would.
  function draw(ctx, { width, height, points, felt = null, seen: seenLog = null, report = null, reach, contact, charge = null, wrap = null, head = null, swap = null, close = false, view = null, cursor = null, label = null, screen = null, wind = null, vignette: closing = null, cross = null, inset = 0, bottom = 0 }) {
    const look = chargeLook(charge), over = view === "over";
    const seen = !points || points.every((p) => seeOf(p) >= 1);
    ctx.clearRect(0, 0, width, height);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (screen && screen.dim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${screen.dim})`;
      ctx.fillRect(0, 0, width, height);
    }
    vignette(ctx, width, height, closing);
    if (!seen && points.length) {
      unseenPath(ctx, points, close, reach, look, head);
    } else if (close && points && points.length) {
      ctx.globalAlpha = TOO_CLOSE.alpha;
      ctx.beginPath();
      const end = points[points.length - 1];
      if (points.length > 1 && length(points) >= RING_UNDER) {
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      } else ctx.arc(end.x, end.y, TOO_CLOSE.ring, 0, 2 * Math.PI);
      stroke(ctx, TOO_CLOSE.width);
      ctx.font = `${TOO_CLOSE.px}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.textBaseline = "middle";
      ctx.fillStyle = PATH;
      ctx.fillText(TOO_CLOSE.text, end.x + TOO_CLOSE.ring + 4, end.y);
      ctx.globalAlpha = 1;
    } else if (points && points.length) {
      ctx.globalAlpha = reach ? 1 : OUT_OF_REACH.alpha;
      ctx.setLineDash(reach ? [] : OUT_OF_REACH.dash);
      ctx.beginPath();
      const line = points.length > 1 && length(points) >= RING_UNDER;
      if (line) {
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      } else {
        const end = points[points.length - 1];
        ctx.arc(end.x, end.y, RING_RADIUS, 0, 2 * Math.PI);
      }
      if (look) stroke(ctx, look.width, look.color);
      else stroke(ctx, PATH_WIDTH);
      ctx.setLineDash([]);
      if (line && head && head.r > 0 && seeOf(head) > 0) {
        if (seeOf(head) < 1) ctx.globalAlpha = (reach ? 1 : OUT_OF_REACH.alpha) * seeOf(head);
        headDisc(ctx, head, look);
      }
      ctx.globalAlpha = 1;
    }
    if (reach && contact && !close && !over && seeOf(contact) > 0) {
      const fade = seeOf(contact) < 1;
      if (fade) ctx.globalAlpha = seeOf(contact);
      ctx.beginPath();
      ctx.arc(contact.x, contact.y, CONTACT_RADIUS, 0, 2 * Math.PI);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = CONTACT;
      ctx.lineWidth = 2;
      ctx.stroke();
      if (fade) ctx.globalAlpha = 1;
    }
    const wrapping = wrapLook(wrap);
    for (const m of [look, wrapping]) {
      if (!m || !(m.glow > 0)) continue;
      const at = over && cursor && Number.isFinite(cursor.x) && Number.isFinite(cursor.y) ? cursor : { x: width / 2, y: height / 2 };
      meter(ctx, at.x, at.y, m);
    }
    if (!over) {
      ctx.beginPath();
      ctx.arc(width / 2, height / 2, DOT_RADIUS, 0, 2 * Math.PI);
      ctx.fillStyle = OUTLINE;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(width / 2, height / 2, DOT_RADIUS - 0.75, 0, 2 * Math.PI);
      ctx.fillStyle = PATH;
      ctx.fill();
    }
    if (cross && !over) crosshair(ctx, width / 2, height / 2, cross);
    if (swap) hintAt(ctx, width, height, swap);
    if (label) {
      ctx.font = `${LABEL_PX}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.textBaseline = "top";
      const w = ctx.measureText(label).width;
      ctx.fillStyle = BACKING;
      ctx.fillRect(width / 2 - w / 2 - PAD, LABEL_TOP - PAD, w + 2 * PAD, LABEL_PX + 2 * PAD);
      ctx.fillStyle = TEXT;
      ctx.fillText(label, width / 2 - w / 2, LABEL_TOP);
    }
    // (bodies, slice 4: the clone's log at the top left, yours at the
    // bottom left, above the testing bars when they show)
    if (seenLog && seenLog.length) logDraw(ctx, seenLog, MARGIN, false);
    const bars = wind ? windBars(wind, { width, height }) : [];
    if (felt && felt.length) logDraw(ctx, felt, height - MARGIN - inset - (bars.length ? bars.length * (BAR_H + BAR_GAP) + 12 : 0), true);
    if (wind) windDraw(ctx, bars);
    if (screen || report) sheetDraw(ctx, width, height, screen, report, bottom);
  }

  // A log's lines ({ text, alpha }) on a dark backing at the left, from `y`
  // down (or, `up`, ending at `y`), each at its own alpha.
  function logDraw(ctx, lines, y, up) {
    ctx.font = `${FONT_PX}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textBaseline = "top";
    const h = lines.length * LINE_PX + 2 * PAD - (LINE_PX - FONT_PX);
    const top = up ? y - h : y;
    const w = Math.max(...lines.map((l) => ctx.measureText(l.text).width));
    const a = Math.max(...lines.map((l) => l.alpha));
    ctx.globalAlpha = a;
    ctx.fillStyle = BACKING;
    ctx.fillRect(MARGIN, top, w + 2 * PAD, h);
    ctx.fillStyle = TEXT;
    lines.forEach((l, i) => {
      ctx.globalAlpha = Math.max(0, Math.min(1, l.alpha));
      ctx.fillText(l.text, MARGIN + PAD, top + PAD + i * LINE_PX);
    });
    ctx.globalAlpha = 1;
  }

  // `text` broken into lines no wider than `max` px by `measure` (text →
  // px), at spaces; a word wider than `max` stands alone.
  function wrapText(text, max, measure) {
    const out = [];
    let line = "";
    for (const word of String(text).split(/\s+/).filter((w) => w)) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next) > max) {
        out.push(line);
        line = word;
      } else line = next;
    }
    if (line) out.push(line);
    return out;
  }

  // The death screen and the after-fight report, as one sheet (the HUD
  // pass, round 3, 2026-12-17): flat, in the bottom bar's type (11 px
  // words, 10 px upper-case keys in a column of their own, 22 px rows on
  // faint rules), white straight on the world (no panel; the death
  // screen's dim behind), in the middle and above the bar (`bottom`: css
  // px the bar takes at the bottom edge). The death screen's rows: the
  // title as the key and the cause beside it; then the run's (`run`:
  // [{ key, text }] or strings); then the report's two columns (yours on
  // the left; each harm a line, what killed last, red); then the hint.
  const SHEET = { px: 11, key: 10, row: 22, line: 16, keyW: 84, w: 760, gap: 28, top: 0.24 };
  const SHEET_TEXT = "#ece9e1", SHEET_DIM = "rgba(236,233,225,0.55)", SHEET_RULE = "rgba(255,255,255,0.28)", SHEET_RED = "#ff8a70";
  const SHEET_FONT = "ui-monospace, Menlo, Consolas, monospace";
  const REPORT_MOST = 22;
  function sheetDraw(ctx, width, height, screen, report, bottom) {
    const w = Math.min(SHEET.w, width - 2 * MARGIN), x0 = Math.round((width - w) / 2), valW = w - SHEET.keyW;
    const word = () => { ctx.font = `${SHEET.px}px ${SHEET_FONT}`; ctx.letterSpacing = "0px"; };
    const keyFont = () => { ctx.font = `${SHEET.key}px ${SHEET_FONT}`; ctx.letterSpacing = "0.6px"; };
    word();
    const measure = (t) => ctx.measureText(t).width;
    // the key/value rows, top down
    const rows = [];
    if (screen) {
      const [title, tail] = String(screen.title || "").split(" — ");
      const cause = wrapText(screen.sub || "", valW, measure);
      rows.push({ key: title, keyColor: SHEET_RED, text: cause[0] || "" });
      for (const more of cause.slice(1)) rows.push({ key: "", text: more });
      for (const r of Array.isArray(screen.run) ? screen.run : []) {
        const { key, text } = typeof r === "string" ? { key: "", text: r } : r;
        wrapText(text, valW, measure).forEach((t, i) => rows.push({ key: i ? "" : key, text: t }));
      }
      screen = { hint: screen.hint || tail || null };
    }
    const cols = report ? report.columns || [] : [];
    let colRows = null, colW = 0;
    if (cols.length) {
      colW = (w - SHEET.gap * (cols.length - 1)) / cols.length;
      colRows = cols.map((c) => {
        let lines = [];
        for (const l of c.lines) lines.push(...wrapText(l, colW - 12, measure).map((t, i) => (i ? `  ${t}` : t)));
        if (lines.length > REPORT_MOST) lines = lines.slice(0, REPORT_MOST - 1).concat("  and more.");
        return { title: c.title, lines, killed: wrapText(c.killed, colW, measure) };
      });
    }
    const colTall = colRows ? Math.max(...colRows.map((c) => c.lines.length + c.killed.length)) : 0;
    const hintAfter = screen ? screen.hint : cols.length ? "Esc, TAB or an attack closes this" : null;
    const h = rows.length * SHEET.row + (colRows ? (rows.length ? SHEET.row / 2 : 0) + SHEET.row + 6 + colTall * SHEET.line : 0) + (hintAfter ? SHEET.row : 0);
    const floor = height - (bottom > 0 ? bottom : MARGIN) - 12;
    const y0 = Math.round(Math.max(MARGIN, Math.min(height * SHEET.top, floor - h)));
    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
    ctx.shadowOffsetY = 1;
    ctx.shadowBlur = 2;
    const rule = (x, y, len, color = SHEET_RULE) => { ctx.fillStyle = color; ctx.fillRect(x, y - 1, len, 1); };
    let y = y0;
    for (const r of rows) {
      const mid = y + SHEET.row / 2;
      if (r.key) { keyFont(); ctx.fillStyle = r.keyColor || SHEET_DIM; ctx.fillText(String(r.key).toUpperCase(), x0, mid); }
      word();
      ctx.fillStyle = r.color || SHEET_TEXT;
      if (r.text) ctx.fillText(r.text, x0 + SHEET.keyW, mid);
      y += SHEET.row;
      rule(x0, y, w);
    }
    if (colRows) {
      ctx.globalAlpha = Math.max(0, Math.min(1, report.alpha ?? 1));
      if (rows.length) y += SHEET.row / 2;
      colRows.forEach((c, k) => {
        const x = x0 + k * (colW + SHEET.gap);
        keyFont();
        ctx.fillStyle = SHEET_DIM;
        ctx.fillText(String(c.title).toUpperCase(), x, y + SHEET.row / 2);
        rule(x, y + SHEET.row, colW);
        let ly = y + SHEET.row + 6 + SHEET.line / 2;
        word();
        ctx.fillStyle = SHEET_TEXT;
        for (const t of c.lines) { ctx.fillText(t, x, ly); ly += SHEET.line; }
        ctx.fillStyle = SHEET_RED;
        for (const t of c.killed) { ctx.fillText(t, x, ly); ly += SHEET.line; }
      });
      y += SHEET.row + 6 + colTall * SHEET.line;
      ctx.globalAlpha = 1;
    }
    if (hintAfter) {
      word();
      ctx.fillStyle = SHEET_DIM;
      ctx.fillText(hintAfter, x0 + (screen ? SHEET.keyW : 0), y + SHEET.row / 2);
    }
    ctx.restore();
    ctx.letterSpacing = "0px";
    ctx.textAlign = "start";
    ctx.textBaseline = "top";
  }

  // `text` while `now` is within LABEL_MS of `since` (ms), else null.
  function notice(text, since, now) {
    if (since === null || since === undefined) return null;
    return now - since < LABEL_MS ? text : null;
  }

  const seeOf = (p) => (p && Number.isFinite(p.see) ? Math.max(0, Math.min(1, p.see)) : 1);

  // The blunt head's disc at `head` (its radius held to HEAD_MIN..HEAD_MAX),
  // in the path's colour (`look`'s, while charging) with a thin outline.
  function headDisc(ctx, head, look) {
    ctx.beginPath();
    ctx.arc(head.x, head.y, Math.min(HEAD_MAX, Math.max(HEAD_MIN, head.r)), 0, 2 * Math.PI);
    ctx.fillStyle = look ? look.color : PATH;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // The path (and its head, or its "too close") where the eyes see only
  // some of it: as `draw` would, a segment at a time at the lesser `see` of
  // its ends; a ring, the head disc and the words at their own point's.
  function unseenPath(ctx, points, close, reach, look, head) {
    const base = close ? TOO_CLOSE.alpha : reach ? 1 : OUT_OF_REACH.alpha;
    const strokeIt = () => (close ? stroke(ctx, TOO_CLOSE.width) : look ? stroke(ctx, look.width, look.color) : stroke(ctx, PATH_WIDTH));
    const end = points[points.length - 1], line = points.length > 1 && length(points) >= RING_UNDER;
    ctx.setLineDash(reach || close ? [] : OUT_OF_REACH.dash);
    if (line) {
      for (let i = 1; i < points.length; i++) {
        const a = Math.min(seeOf(points[i - 1]), seeOf(points[i]));
        if (!(a > 0)) continue;
        ctx.globalAlpha = base * a;
        ctx.beginPath();
        ctx.moveTo(points[i - 1].x, points[i - 1].y);
        ctx.lineTo(points[i].x, points[i].y);
        strokeIt();
      }
    } else if (seeOf(end) > 0) {
      ctx.globalAlpha = base * seeOf(end);
      ctx.beginPath();
      ctx.arc(end.x, end.y, close ? TOO_CLOSE.ring : RING_RADIUS, 0, 2 * Math.PI);
      strokeIt();
    }
    ctx.setLineDash([]);
    if (close && seeOf(end) > 0) {
      ctx.globalAlpha = base * seeOf(end);
      ctx.font = `${TOO_CLOSE.px}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.textBaseline = "middle";
      ctx.fillStyle = PATH;
      ctx.fillText(TOO_CLOSE.text, end.x + TOO_CLOSE.ring + 4, end.y);
    } else if (!close && line && head && head.r > 0 && seeOf(head) > 0) {
      ctx.globalAlpha = base * seeOf(head);
      headDisc(ctx, head, look);
    }
    ctx.globalAlpha = 1;
  }

  // The swap hint at the bottom centre, in the bottom bar's type (Bar:
  // 11px mono, white with a shadow, no panel) and on its grid: it sits on
  // the bar's lowest row (EDGE + ROW/2 up from the bottom), over the same
  // faint rule, so it lines up with both corners' last rows. "hold E" (or
  // any "<keys>:" before the words) is the row's label, small and dim, as
  // the corners' labels are; a ring fills as E is held (none with `ring`
  // false); a refused swap's words sit one row above, in the error tone.
  function hintAt(ctx, width, height, { text, progress = 0, ring: hasRing = true, error = null }) {
    const FONT = "ui-monospace, Menlo, Consolas, monospace";
    const y = height - HINT_EDGE - HINT_ROW / 2, rule = height - HINT_EDGE - 0.5;
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
    ctx.shadowOffsetY = 1;
    ctx.shadowBlur = 3;
    if (error) {
      ctx.font = `${HINT_PX}px ${FONT}`;
      const w = ctx.measureText(error).width;
      ctx.fillStyle = ERROR;
      ctx.fillText(error, Math.round(width / 2 - w / 2), y - HINT_ROW);
    }
    if (!text) { ctx.restore(); ctx.textBaseline = "top"; return; }
    const m = /^([^:]{1,14}):\s*(.*)$/.exec(text);
    const key = m ? m[1].toUpperCase() : "", words = m ? m[2] : text;
    ctx.font = `${HINT_KEY_PX}px ${FONT}`;
    const kw = key ? ctx.measureText(key).width + 0.06 * HINT_KEY_PX * key.length + HINT_GAP : 0;
    ctx.font = `${HINT_PX}px ${FONT}`;
    const ww = ctx.measureText(words).width, ring = hasRing ? 2 * HINT_RING + HINT_GAP : 0;
    const total = ring + kw + ww, left = Math.round(width / 2 - total / 2);
    // the rule under the row, as the corners' rows have
    ctx.shadowColor = "transparent";
    ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
    ctx.fillRect(left, Math.round(rule), Math.round(total), 1);
    ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
    if (hasRing) {
      const cx = left + HINT_RING, p = Math.max(0, Math.min(1, progress));
      ctx.beginPath();
      ctx.arc(cx, y, HINT_RING - 1, 0, 2 * Math.PI);
      ctx.strokeStyle = "rgba(236, 233, 225, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (p > 0) {
        ctx.shadowColor = "transparent";
        ctx.beginPath();
        ctx.arc(cx, y, HINT_RING - 1, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * p);
        ctx.strokeStyle = HINT_GOLD;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
      }
    }
    if (key) {
      ctx.font = `${HINT_KEY_PX}px ${FONT}`;
      ctx.fillStyle = "rgba(236, 233, 225, 0.55)";
      if ("letterSpacing" in ctx) ctx.letterSpacing = `${0.06 * HINT_KEY_PX}px`;
      ctx.fillText(key, left + ring, y);
      if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    }
    ctx.font = `${HINT_PX}px ${FONT}`;
    ctx.fillStyle = HINT_TEXT;
    ctx.fillText(words, left + ring + kw, y);
    ctx.restore();
    ctx.textBaseline = "top";
  }

  // The swap line `draw` takes as `swap` (or null: nothing to show), from
  // what the rack offers (`offer`: Rack.offer's { text, take }, or null),
  // how far E has been held toward it (`progress`, 0..1), a refused swap's,
  // put-down's or grip's words (`error`, or null) and, with nothing in
  // reach while E is held and a hand holds something (3D-1 call 6), `put`
  // ({ near: within the rack's reach }): E with a hand's button puts that
  // hand's item down, on its rack place or at the feet. A take that can be
  // sent fills a ring as E is held; nothing else has one.
  function swapBox({ offer = null, progress = 0, error = null, put = null }) {
    const text = offer ? offer.text : put ? `E + click: put that hand's item ${put.near ? "back on the rack" : "down at your feet"}` : null;
    if (!text && !error) return null;
    const ring = !!offer && !!offer.take;
    return { text, progress: ring ? progress : 0, ring, error };
  }

  return { project, reticle, discRadius, chargeLook, wrapLook, wrapText, viewLabel, notice, slot, windBars, swapBox, draw };
})();
