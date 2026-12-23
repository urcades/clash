// This page's arena: each page fights in its own (two pages sharing one
// would run two clones' minds and two players on the same two bodies). The
// arena is named by a random id kept in the tab's sessionStorage, so a
// reload of the tab comes back to its arena and a new tab gets a new one.
// When storage can't be read or written, the id is fresh for this load.
// The server takes ids of 1 to 32 characters, a-z and 0-9 only.
//
//   Room.id(storage, random) → the id: `storage` is sessionStorage (or a
//     stand-in; reads and writes may throw), `random(n)` gives n random
//     bytes.
//   Room.wsUrl(location, id, range) → the WebSocket URL for that arena (the
//     gun range's own arenas when `range`; the meadow's when "meadow";
//     the tower greybox's when "tower").
//   Room.keep(storage) → what this tab's town remembers between pages (a
//     trip to a deathmatch and back): { get(key), set(key, value), clear() },
//     JSON values in one sessionStorage entry beside the arena's id; a
//     storage that can't be read or written remembers nothing.
//   Room.FULL: how the server's refusal starts when every arena is taken.
window.Room = (() => {
  const KEY = "arena";
  const VALID = /^[a-z0-9]{1,32}$/;
  const FULL = "arena full:";

  const fresh = (random) => Array.from(random(8), (b) => b.toString(16).padStart(2, "0")).join("");

  function id(storage, random) {
    try {
      const kept = storage.getItem(KEY);
      if (typeof kept === "string" && VALID.test(kept)) return kept;
      const made = fresh(random);
      storage.setItem(KEY, made);
      return made;
    } catch {
      return fresh(random);
    }
  }

  // (the gun range: `range` true asks for the range's own arenas; beasts,
  // slice 1: "meadow" the meadow's)
  function wsUrl(location, arena, range = false) {
    const mode = range === "meadow" || range === "tower" ? `&mode=${range}` : range ? "&mode=range" : "";
    return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?arena=${arena}${mode}`;
  }

  const TOWN = "clash.town";
  function keep(storage) {
    let all = {};
    try { const v = JSON.parse(storage.getItem(TOWN) || "{}"); if (v && typeof v === "object") all = v; } catch { /* (nothing kept) */ }
    const save = () => { try { storage.setItem(TOWN, JSON.stringify(all)); } catch { /* (this page only) */ } };
    return {
      get: (key) => all[key],
      set: (key, value) => { all[key] = value; save(); },
      clear: () => { all = {}; save(); },
    };
  }

  return { id, wsUrl, keep, VALID, FULL };
})();
