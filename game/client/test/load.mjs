// Loads browser scripts from game/client into this process, in order, the
// way the page does: each assigns its global on `window`, which here is
// `globalThis`.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export function load(files) {
  globalThis.window = globalThis;
  // (the arena, slice 1: the place comes first, as on the page; until a
  // test says otherwise it is Place.FLAT, the old room)
  if (!globalThis.Place) files = ["place.js", ...files.filter((f) => f !== "place.js")];
  for (const name of files) {
    const file = path.join(dir, name);
    vm.runInThisContext(fs.readFileSync(file, "utf8"), { filename: file });
  }
  return globalThis;
}
