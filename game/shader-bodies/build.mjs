// Builds the shader-bodies prototype's page: one HTML file with the game's
// own drawing code, limbs.js (the bodies drawn by a shader) and the data
// both draw: bodies, what they wear, a walk, and a small place.
//
//   cargo run --release -p duel --example bodies_dump > /tmp/bodies.json
//   node game/shader-bodies/build.mjs /tmp/bodies.json out.html
import { readFileSync, writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), client = join(here, "../client");
const [, , bodiesFile, outFile] = process.argv;
const js = (name) => readFileSync(join(client, name), "utf8");
const dump = JSON.parse(readFileSync(bodiesFile, "utf8"));

// The game's modules in a bare window, to dress the bodies and pose the walk
const win = { CORE_WASM: readFileSync(join(client, "core.wasm")).toString("base64") };
win.window = win;
const box = vm.createContext({ window: win, console, performance, WebAssembly });
for (const f of ["mat.js", "ik.js", "core.js", "voxels.js", "rig.js", "motion.js", "groom.js", "outfit.js"]) {
  vm.runInContext(js(f), box, { filename: f });
  for (const k of Object.keys(win)) if (!(k in box)) box[k] = win[k];
}
const { Voxels, Rig, Motion, Groom, Outfit } = win;

const mm = dump.voxel_mm, origins = Voxels.origins(dump.anatomy, mm), base = Groom.rebase(origins);
const rig = Rig.build(dump.anatomy, mm);

// A body's layers, each the cells of one voxel set: [part, x, y, z, tissue,
// r, g, b] (r −1: its tissue's colour)
function figure(name, form, suit, look) {
  const src = dump.bodies[form], set = Voxels.create();
  for (const [p, x, y, z, t] of src.voxels) Voxels.put(set, p, x, y, z, t, 0, null, 0);
  const full = { ...Groom.roll(7, form === "female" ? 1 : 0), outfit: "none", kit: "none", ...look };
  const world = (part, x, y, z, tissue) => ({ part, tissue, x: base[part][0] + x, y: base[part][1] + y, z: base[part][2] + z });
  const cells = src.voxels.map(([p, x, y, z, t]) => world(p, x, y, z, t));
  const worn = suit ? src.suits[suit] : [];
  const dress = Outfit.fit(Outfit.template(full, cells), set, base, new Set());
  const palette = Groom.palette(full, Voxels.COLORS) || Voxels.COLORS;
  const armour = worn.map(([, p, x, y, z]) => world(p, x, y, z));
  const helmet = armour.filter((c) => c.part === 0).map((c) => [c.x, c.y, c.z]).concat(dress.head);
  const fit = Groom.fit(Groom.template(full, cells, armour), set, base, helmet, palette[0]);
  const paint = new Map([...fit.paint, ...dress.paint]);
  const list = (s) => (s ? Array.from(s.voxels.values(), (v) => [v.part, v.x, v.y, v.z, v.tissue, ...(v.rgb || [-1, 0, 0])]) : []);
  const layers = [list(set).map((c) => {
    const rgb = c[4] === 0 ? paint.get(Voxels.key(c[0], c[1], c[2], c[3])) : null;
    return rgb ? [c[0], c[1], c[2], c[3], c[4], ...rgb] : c;
  })];
  if (worn.length) layers.push(worn.map(([, p, x, y, z, r, g, b]) => [p, x, y, z, 0, r, g, b]));
  if (dress.set) layers.push(list(dress.set));
  if (fit.hair) layers.push(list(fit.hair));
  return { name, palette, layers: layers.filter((l) => l.length) };
}
const suits = Object.keys(dump.bodies.male.suits);
const figures = [
  figure("Bare", "male", null, {}),
  figure("Plate", "male", suits[suits.length - 1], {}),
  figure("Power armour", "male", null, { outfit: "powered-marine", kit: "full" }),
  figure("Tactical", "female", null, { outfit: "tactical-urban", kit: "full" }),
];

// Poses: the bones' matrices, frame by frame, of a body standing at the
// origin facing its front (the page moves and turns the whole of it)
const STEP = 1 / 30;
function clip(seconds, state, from = 2) {
  const s = { pos: [0, 0, 0], yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 0, vy: 0, look: { yaw: 0, pitch: 0 }, travel: [0, 1], feet: Motion.feet(), ...state };
  const a = Rig.zero(rig), out = [];
  const n = Math.round(seconds / STEP);
  for (let i = -Math.round(from / STEP); i < n; i++) {
    s.t += STEP; s.stride += s.speed * STEP;
    Motion.step(rig, s, STEP);
    Motion.angles(rig, s, a);
    if (state.arms) state.arms(a, i / n);
    if (i >= 0) out.push(Rig.matrices(rig, Motion.root(s, a, undefined), Rig.clamp(rig, a), new Float32Array(16 * rig.bones.length)));
  }
  return out;
}
const period = (v) => Motion.cycle(v) / v;
const guard = (a) => {
  // the arms up as on a held gun: the elbows and shoulders bent hard, a
  // hard case for the joints
  a["upper-left-arm"][0] = 62; a["upper-right-arm"][0] = 48;
  a["lower-left-arm"][0] = 70; a["lower-right-arm"][0] = 88;
};
const clips = {
  Stand: clip(2, {}),
  Walk: clip(period(1.5), { speed: 1.5 }),
  Run: clip(period(5), { speed: 5, arms: guard }),
  Crouch: clip(1, { crouch: 0.35, arms: guard }),
};

const skin = Rig.skin(rig, mm), rest = Rig.rest(rig);
// packed: each layer its cells as Int16, each clip its matrices as Float32
const chunks = [];
let size = 0;
const pack = (view) => {
  const b = Buffer.from(view.buffer, view.byteOffset, view.byteLength), pad = (4 - (b.length % 4)) % 4;
  const at = size;
  chunks.push(b, Buffer.alloc(pad));
  size += b.length + pad;
  return [at, view.length];
};
const meta = {
  mm, origins, rest: Array.from(rest), skin: { parent: Array.from(skin.parent), radius: Array.from(skin.radius), splits: skin.splits },
  figures: figures.map((f) => ({ name: f.name, palette: f.palette, layers: f.layers.map((l) => pack(Int16Array.from(l.flat()))) })),
  clips: Object.fromEntries(Object.entries(clips).map(([k, c]) => {
    const all = new Float32Array(c.length * 16 * rig.bones.length);
    c.forEach((m, i) => all.set(m, i * m.length));
    return [k, { at: pack(all), frames: c.length, bones: rig.bones.length, step: STEP }];
  })),
  place: readFileSync(join(client, "../models/ring.txt"), "utf8"),
};
const data = Buffer.concat(chunks);
const files = ["mat.js", "sight.js", "noise.js", "paint.js", "voxels.js", "place.js", "sky.js", "air.js", "render.js"].map(js);
files.push(readFileSync(join(here, "limbs.js"), "utf8"), readFileSync(join(here, "page.js"), "utf8"));
const html = readFileSync(join(here, "page.html"), "utf8")
  .replace("/*META*/", () => `window.LAB = ${JSON.stringify(meta).replace(/</g, "\\u003c")};\nwindow.LAB_DATA = "${deflateRawSync(data, { level: 9 }).toString("base64")}";`)
  .replace("/*CODE*/", () => files.join("\n").replace(/<\/script/g, "<\\/script"));
writeFileSync(outFile, html);
console.log(outFile, (html.length / 1e6).toFixed(2), "MB;", figures.map((f) => `${f.name} ${f.layers.map((l) => l.length)}`).join("; "), "|", Object.entries(clips).map(([k, c]) => `${k} ${c.length}`).join(", "));
