// Blood, slice 4: the organs in the browser, from the server's `organs`
// frame (each body's retching, and how long it has not breathed). Pure but
// for the state it keeps.
//
// Retching comes in waves (retch.ms long, one every period the frame
// gives): the body doubles over (crouches), cannot strike or raise its
// guard (the server refuses both too), and its view dips. A body that
// cannot breathe goes on as it is until the server's faint and death.
// Spilled intestines hang from their wound (Organs.spillModel), a look.
//
//   Organs.create() → state;  Organs.take(state, rows, now)
//   Organs.retching(state, body, now, values) → in a wave now
//   Organs.breathless(state, body) → it cannot breathe
//   Organs.spillModel() → the loop's voxels
//   Organs.spills(wounds, body) → its spilled wounds
window.Organs = (() => {
  const GUT = [150, 100, 70], DARK = [120, 78, 54];

  const create = () => ({ bodies: new Map() });

  // The frame's rows (Net's: body → { retchAgoMs, everyMs, breathlessMs })
  // seen at `now` (ms).
  function take(state, rows, now) {
    state.bodies = new Map();
    for (const [body, r] of rows) state.bodies.set(body, { since: r.everyMs > 0 ? now - r.retchAgoMs : null, every: r.everyMs, breathless: r.breathlessMs > 0 });
  }

  const retchMs = (values) => (values && Number.isFinite(values["retch.ms"]) ? values["retch.ms"] / 1000 : 1500);

  function retching(state, body, now, values) {
    const r = state.bodies.get(body);
    if (!r || r.since === null || !(r.every > 0) || now < r.since) return false;
    return (now - r.since) % r.every < retchMs(values);
  }

  const breathless = (state, body) => !!(state.bodies.get(body) && state.bodies.get(body).breathless);

  // A loop of gut hanging from its wound: a short chain down and a curl,
  // its origin at the top.
  function spillModel() {
    const out = [];
    const put = (x, y, z, rgb) => out.push({ part: 0, x, y, z, rgb });
    for (let y = 0; y >= -4; y--) put(0, y, 0, y % 2 ? DARK : GUT);
    put(1, -5, 0, GUT); put(2, -4, 0, DARK); put(2, -3, 0, GUT); put(1, -2, 1, GUT);
    return out;
  }

  // Body `body`'s spilled wounds, from Net's wounds.
  const spills = (wounds, body) => wounds.filter((w) => w.body === body && w.spilled);

  return { create, take, retching, breathless, spillModel, spills, retchMs };
})();
