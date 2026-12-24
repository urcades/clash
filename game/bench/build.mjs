// Builds the movement bench: one HTML file that poses and draws a body with
// the game's own code, beside the same body as an older commit had it.
//
//   cargo run --release -p duel --example bodies_dump > /tmp/bodies.json
//   node game/bench/build.mjs /tmp/bodies.json out.html [the older commit, e.g. origin/main]
//
// Each side is the whole client of its commit in a window of its own (the
// files only ever name `window` and each other), so "before" really is what
// that commit did. Without a commit only today's side is made.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FILES } from "./measure.mjs";

const here = dirname(fileURLToPath(import.meta.url)), client = join(here, "../client");
const [, , bodiesFile, outFile, before] = process.argv;
const now = (name) => (existsSync(join(client, name)) ? readFileSync(join(client, name)) : null);
const then = (name) => { try { return execFileSync("git", ["show", `${before}:game/client/${name}`], { cwd: here, maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }); } catch { return null; } };
const DRAWN = ["core.js", "place.js", "sight.js", "noise.js", "paint.js", "sky.js", "air.js", "render.js"];
const NAMES = [...new Set([...DRAWN.slice(0, 2), ...FILES, ...DRAWN.slice(2)])];
const clips = readFileSync(join(here, "clips.js"), "utf8");
// one client as a function of the window it is to live in
const side = (read) => `(function (window) { with (window) {\nwindow.CORE_WASM = ${JSON.stringify(read("core.wasm").toString("base64"))};\n${[...NAMES.map((n) => read(n)).filter(Boolean).map((b) => b.toString("utf8")), clips].join("\n")}\n} })`;
const sides = { now: side(now) };
if (before) sides.before = side(then);

// the body as it is dressed: its own voxels, and each suit's over them
const dump = JSON.parse(readFileSync(bodiesFile, "utf8"));
for (const b of Object.values(dump.bodies)) b.suits = { "light-plate": b.suits["light-plate"], "heavy-plate": b.suits["heavy-plate"] };
const zip = (text) => deflateRawSync(Buffer.from(text), { level: 9 }).toString("base64");
const html = readFileSync(join(here, "page.html"), "utf8")
  .replace("/*DATA*/", () => `window.BENCH = { data: "${zip(JSON.stringify(dump))}", sides: { ${Object.entries(sides).map(([k, v]) => `${k}: "${zip(v)}"`).join(", ")} } };`)
  .replace("/*CODE*/", () => readFileSync(join(here, "page.js"), "utf8").replace(/<\/script/g, "<\\/script"));
writeFileSync(outFile, html);
console.log(outFile, (html.length / 1e6).toFixed(2), "MB,", Object.keys(sides).join(" and "));
