// (outfits as items) Writes game/models/outfits.txt, the server's outfit
// catalogue (crate::outfits), from the cosmetics sandbox's export:
//
//   node game/tools/outfits-catalogue.mjs <items.json> <body.js> > game/models/outfits.txt
//
// items.json and body.js are game/cosmetics/ on claude/project-thread-kzlgdg
// (PR 51). Each outfit item becomes one line
//   i <outfit> <piece> <layer> <mass_g> <name> <voxels>
// its piece the one most of its voxels lie over (armour::piece_of), its
// name with spaces as `_`, and its voxels base64 of 8 bytes each: part,
// x + 64, y + 64, z + 64 (the part's frame, as armour::Cell), material
// (crate::items::MATERIALS' index, + 128 when flush: in place of the skin)
// and r, g, b. A cell two items share is the later item's only. Each piece
// of the game's own armour an outfit wears is a line
//   g <outfit> <suit> <piece> <recolour or ->
// recolour (a refinished piece) base64 of 7 bytes each: part, x + 64,
// y + 64, z + 64, r, g, b.
import fs from "node:fs";

const [itemsPath, bodyPath] = process.argv.slice(2);
const cat = JSON.parse(fs.readFileSync(itemsPath, "utf8"));
const window = {};
new Function("window", fs.readFileSync(bodyPath, "utf8"))(window);
const OG = window.BODY.origins;
const MATERIALS = ["steel", "iron", "wood", "leather", "padding", "obsidian", "stone", "mail", "cloth", "ceramic", "aramid", "bronze", "scale", "fur", "straw", "polymer", "glass"];
const SUITS = ["none", "cloth", "mail", "light-plate", "heavy-plate", "works-plate", "power-armour"];
const PIECES = ["helmet", "gorget", "cuirass", "fauld", "upper-left", "upper-right", "fore-left", "fore-right", "gauntlet-left", "gauntlet-right", "thigh-left", "thigh-right", "shin-left", "shin-right", "boot-left", "boot-right"];
const pieceOf = (part, y) => [0, 1, 2, 3, 4, 6, 8, 8, 5, 7, 9, 9, null, 14, null, 15][part] ?? (part === 12 ? (y > -21 ? 10 : 12) : (y > -21 ? 11 : 13));
const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const out = [];
const byOutfit = new Map();
for (const it of cat.items) { if (!byOutfit.has(it.outfit)) byOutfit.set(it.outfit, []); byOutfit.get(it.outfit).push(it); }
for (const [outfit, list] of byOutfit) {
  // a cell's last item
  const owner = new Map();
  list.forEach((it, n) => { for (const v of it.voxels || []) owner.set(v.slice(0, 4).join(","), n); });
  list.forEach((it, n) => {
    if (it.game) {
      const s = SUITS.indexOf(it.suit), p = PIECES.indexOf(it.piece);
      if (s < 1 || p < 0) throw new Error(`${outfit}: ${it.suit} ${it.piece}`);
      const rc = it.recolour ? b64(it.recolour.flatMap(([part, x, y, z, hex]) => [part, x + 64, y + 64, z + 64, ...[0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))])) : "-";
      out.push(`g ${outfit} ${s} ${p} ${rc}`);
      return;
    }
    const bytes = [], count = new Array(16).fill(0);
    for (const [part, x, y, z, mat, hex, flush] of it.voxels || []) {
      if (owner.get([part, x, y, z].join(",")) !== n) continue;
      const m = MATERIALS.indexOf(mat);
      if (m < 0) throw new Error(`${outfit}/${it.name}: ${mat}`);
      bytes.push(part, x + 64, y + 64, z + 64, m + (flush ? 128 : 0), ...[0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)));
      const pc = pieceOf(part, OG[part][1] + y);
      if (pc !== null && pc !== undefined) count[pc]++;
    }
    if (!bytes.length) return;
    const piece = count.indexOf(Math.max(...count));
    out.push(`i ${outfit} ${piece} ${it.layer} ${it.mass_g} ${it.name.replace(/\s+/g, "_")} ${b64(bytes)}`);
  });
}
process.stdout.write(`# outfits as items: written by game/tools/outfits-catalogue.mjs; do not edit\n${out.join("\n")}\n`);
