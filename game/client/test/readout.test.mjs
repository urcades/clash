// The readout and bodies, slice 4: the two logs and the after-fight report
// (readout.js; the `report` frame and the death's how in net.js).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["net.js", "mortal.js", "readout.js"]);
const { Readout, Net } = window;
const K = Readout.knobs();
const ALL = 0xff;
const base = (over = {}) => Readout.snap({ caps: ALL, ...over });
const words = (evs, say) => evs.map(say).filter((l) => l).map((l) => l.one);

test("its_knobs_are_read_in_natural_units", () => {
  const k = Readout.knobs();
  assert.deepEqual(k, { fade_s: 8, lines: 6, join_ms: 1000, show_s: 15 });
  assert.ok(Readout.knob(k, "log.fade_s", 4000));
  assert.ok(Readout.knob(k, "report.show_s", 30000));
  assert.ok(!Readout.knob(k, "blood.rate", 1));
  assert.equal(k.fade_s, 4);
  assert.equal(k.show_s, 30);
});

test("a_log_joins_the_same_line_within_a_second_and_fades", () => {
  const log = Readout.create();
  const cut = Readout.felt(Readout.blow({ target: 1, by: 2, weapon: "broadsword", contact: "edged", parts: [5] }));
  assert.equal(cut.one, "A cut across your left forearm.");
  Readout.push(log, cut, 0, K);
  Readout.push(log, cut, 500, K);
  assert.deepEqual(Readout.shown(log, 600, K).map((l) => l.text), ["Two cuts to your left forearm."]);
  // past the join: a line of its own
  Readout.push(log, cut, 2000, K);
  assert.equal(Readout.shown(log, 2100, K).length, 2);
  // each fades after log.fade_s, the oldest first
  assert.deepEqual(Readout.shown(log, 500 + 8000 + 1, K).map((l) => l.text), ["A cut across your left forearm."]);
  assert.equal(Readout.shown(log, 2000 + 8000, K).length, 0);
  // at most log.lines lines
  for (let i = 0; i < 9; i++) Readout.push(log, { key: `k${i}`, one: `line ${i}` }, 3000 + i * 100, K);
  assert.deepEqual(Readout.shown(log, 4000, K).map((l) => l.text), ["line 3", "line 4", "line 5", "line 6", "line 7", "line 8"]);
});

test("your_log_says_what_you_felt", () => {
  const prev = base({ wounds: [], breaks: [] });
  const next = base({
    caps: ALL & ~(1 << 1),
    wounds: [{ seq: 1, part: 5, size: 30, cls: 2, artery: true }],
    breaks: [{ part: 14, segment: 1, level: 1 }],
    breathless: true, aflame: true, under: true, bloodPm: 600, woozyPm: 700, faintPm: 450,
  });
  assert.deepEqual(words(Readout.changes(prev, next), Readout.felt), [
    "Blood pumps from your left forearm.",
    "Something cracks in your right shin.",
    "Your right hand won't close.",
    "You can't breathe.",
    "You are burning.",
    "Water in your throat.",
    "You feel light-headed.",
  ]);
  assert.equal(Readout.felt(Readout.blow({ target: 1, by: 2, weapon: "mace", contact: "blunt", parts: [0] })).one, "A blow to the head. The world rings.");
  // your own deeds
  const wrapped = Readout.changes(base({ wounds: [{ seq: 1, part: 5, rolls: 0, plugged: true }] }), base({ wounds: [{ seq: 1, part: 5, rolls: 1 }] }));
  assert.deepEqual(words(wrapped, Readout.felt), ["You wrapped your left forearm.", "You pulled the arrow from your left forearm."]);
  // what is lost at death is not told as lost (the death screen says it)
  assert.deepEqual(words(Readout.changes(base(), base({ caps: 0 })), Readout.felt), []);
  // nothing before the first state
  assert.deepEqual(Readout.changes(null, next), []);
});

test("the_clones_log_says_only_what_shows", () => {
  const prev = base({ hands: ["dagger", "broadsword"], posture: 0 });
  const next = base({
    caps: 0x10, // (its caps lost: inside it, never said)
    hands: ["dagger", null],
    wounds: [{ seq: 1, part: 1, cls: 1, artery: true }, { seq: 2, part: 2, cls: 0, inner: true }],
    breaks: [{ part: 9, segment: 0, level: 2 }, { part: 12, segment: 0, level: 1 }],
    breathless: true, bloodPm: 300, surge: true, posture: 4,
  });
  assert.deepEqual(words(Readout.changes(prev, next), Readout.seen), [
    "Blood spurts from its neck.",
    "Its right arm hangs wrong.",
    "It gasps for air.",
    "It drops its sword.",
    "It falls and lies still.",
  ]);
  assert.equal(Readout.seen(Readout.blow({ target: 2, by: 1, weapon: "broadsword", contact: "edged", parts: [14], own: true })).one, "Your sword bites its right leg.");
  assert.deepEqual(words(Readout.changes(base(), base({ eyes: ["shut", "fine"] })), Readout.seen), ["Its left eye swells shut."]);
  // a stump: what came off
  assert.deepEqual(words(Readout.changes(base(), base({ wounds: [{ seq: 4, part: 6, severed: true }] })), Readout.seen), ["Its left hand comes off."]);
  // heard, not seen
  assert.equal(Readout.heard({ kind: "flinch" }, true).one, "You hear it cry out behind you.");
  assert.equal(Readout.heard({ kind: "posture", from: 0, to: 4 }, false).one, "You hear it fall.");
  assert.equal(Readout.heard({ kind: "surge" }, true), null);
  assert.equal(Readout.reach({ kind: "retch" }), 3);
});

test("the_death_frame_says_how_a_suffocation_came", () => {
  const d = Net.decode("death\n2 0 - - - suffocated edged 0 255 0 drowned\n1 2 broadsword heavy sweep head edged 0 255 0\n");
  assert.equal(d.deaths.get(2).how, "drowned");
  assert.equal(Mortal.cause(d.deaths.get(2)), "Drowned");
  assert.equal(d.deaths.get(1).how, undefined);
  assert.equal(Mortal.cause({ cause: "suffocated", how: "smoke" }), "Choked on smoke");
  assert.equal(Mortal.cause({ cause: "suffocated" }), "Suffocated");
});

test("the_report_tells_each_harm_what_it_did_and_what_killed", () => {
  const msg = Net.decode([
    "report",
    // you: a cut through the forearm that opened its artery and took the grasp
    "h 1 0 9000 2 broadsword light slash blow 5 1 4100 0 0 1",
    // the clone: three like blows to the head by your mace, then one that broke through
    "h 2 0 8000 1 mace heavy swing blow 0 2 15 0 0 0",
    "h 2 1 7000 1 mace heavy swing blow 0 2 15 0 0 0",
    "h 2 2 6000 1 mace heavy swing blow 0 2 15 0 0 0",
    "h 2 3 5000 1 mace heavy swing blow 0 2 41 0 0 16",
    "h 2 4 4000 0 - - - water 0 0 0 0 0 0",
    "h 2 5 3000 0 - - - water 0 0 0 0 0 0",
    "h 2 6 2000 0 - - - breath 255 0 0 0 0 16",
    "d 2 suffocated drowned 0 - edged 0 255 0",
    "",
  ].join("\n"));
  assert.equal(msg.type, "report");
  assert.equal(msg.harms.length, 8);
  const r = Readout.report(msg);
  assert.deepEqual(r.columns.map((c) => c.title), ["You", "The clone"]);
  assert.deepEqual(r.columns[0].lines, ["A cut to the left forearm by the sword: opened the artery; the left hand stopped closing."]);
  assert.equal(r.columns[0].killed, "Lived.");
  assert.deepEqual(r.columns[1].lines, [
    "Three blows to the head by the mace: to the bone.",
    "A blow to the head by the mace: into the brain; knocked senseless.",
    "Went under the water twice.",
    "Blacked out for want of air.",
  ]);
  assert.equal(r.columns[1].killed, "Drowned.");
  // no numbers in it, but the counts in words
  for (const c of r.columns) for (const l of [...c.lines, c.killed]) assert.doesNotMatch(l, /\d/);
  // a cut that freed a hand, and a broken shin
  const words = (h) => { const w = Readout.harmWords(h); return `${w.head(1)}${w.rest}`; };
  assert.equal(words({ cause: "blow", part: 5, what: 1, weapon: "axe", reached: 1 << 2, broke: 0, severed: (1 << 5) | (1 << 6) | (1 << 7), stopped: 1 }), "A cut to the left forearm by the axe: through the muscle, took off the left forearm; the left hand stopped closing.");
  assert.equal(words({ cause: "fall", part: 14, what: 2, weapon: "-", reached: 1 << 3, broke: (1 << 4) | 2, severed: 0, stopped: 1 << 3 }), "A hard fall on the right leg: broke the shin; the right leg gave way.");
  assert.equal(words({ cause: "fire", part: 2, what: 4, weapon: "-", reached: 1, broke: 0, severed: 0, stopped: 0 }), "Burned on the chest.");
});

// (bodies, slice 5: a roll put back on the belt from TAB is not dropped)
test("a_roll_belted_is_not_dropped", () => {
  const a = Readout.snap({ hands: ["roll", null], belted: 2 }), b = Readout.snap({ hands: [null, null], belted: 3 });
  assert.deepEqual(Readout.changes(a, b).filter((e) => e.kind === "drop"), []);
  const c = Readout.snap({ hands: [null, null], belted: 2 });
  assert.equal(Readout.changes(a, c).filter((e) => e.kind === "drop").length, 1);
});

// Creatures, slice 1a: the clone's log says "she" and "her" of a woman,
// and the report names her column; a man's words are as they were.
test("a_woman_is_she_and_her", () => {
  const cut = Readout.blow({ target: 2, by: 1, weapon: "broadsword", contact: "edged", parts: [12], own: true });
  assert.equal(Readout.seen(cut).one, "Your sword bites its left leg.");
  assert.equal(Readout.seen(cut, 1).one, "Your sword bites her left leg.");
  assert.equal(Readout.seen(cut, 1).many(2), "Two cuts to her left leg.");
  assert.equal(Readout.seen({ kind: "posture", from: 0, to: 1 }, 1).one, "She drops to a knee.");
  assert.equal(Readout.seen({ kind: "posture", from: 0, to: 3 }, 1).one, "She drags herself along.");
  assert.equal(Readout.seen({ kind: "wound", part: 5, severed: true }, 1).one, "Her left forearm comes off.");
  assert.equal(Readout.seen({ kind: "drop", weapon: "broadsword" }, 1).one, "She drops her sword.");
  assert.equal(Readout.heard({ kind: "flinch" }, true, 1).one, "You hear her cry out behind you.");
  assert.equal(Readout.heard({ kind: "posture", from: 0, to: 4 }, false, 1).one, "You hear her fall.");
  assert.equal(Readout.heard({ kind: "posture", from: 0, to: 4 }, false).one, "You hear it fall.");
  const r = Readout.report({ deaths: new Map(), harms: [] }, undefined, { 2: 1 });
  assert.deepEqual(r.columns.map((c) => c.title), ["You", "The clone, a woman"]);
  assert.deepEqual(Readout.report({ deaths: new Map(), harms: [] }).columns.map((c) => c.title), ["You", "The clone"]);
});

// Creatures, slice 1b: an orc is named when first seen and in the report's
// title; the report tells its skin as a hide; it is "it" as a man is.
test("an_orc_is_named_and_cut_into_the_hide", () => {
  const ORC = { kind: 1, name: "orc", a: "an orc", hide: true }, MAN = { kind: 0, name: "man", a: "a man", hide: false };
  assert.equal(Readout.seen({ kind: "met", a: "an orc" }).one, "You face an orc.");
  assert.equal(Readout.seen({ kind: "met" }), null);
  const cut = Readout.blow({ target: 2, by: 1, weapon: "broadsword", contact: "edged", parts: [12], own: true });
  assert.equal(Readout.seen(cut).one, "Your sword bites its left leg.");
  const skin = { body: 2, seq: 1, agoMs: 0, by: 1, weapon: "broadsword", attack: "light", variant: "sweep", cause: "blow", part: 12, what: 1, reached: 1, broke: 0, severed: 0, stopped: 0 };
  const msg = { deaths: new Map(), harms: [skin] };
  const orc = Readout.report(msg, undefined, {}, { 2: ORC });
  assert.deepEqual(orc.columns.map((c) => c.title), ["You", "The clone, an orc"]);
  assert.deepEqual(orc.columns[1].lines, ["A cut to the left leg by the sword: into the hide."]);
  const man = Readout.report(msg, undefined, {}, { 2: MAN });
  assert.deepEqual(man.columns.map((c) => c.title), ["You", "The clone"]);
  assert.deepEqual(man.columns[1].lines, ["A cut to the left leg by the sword: skin deep."]);
  assert.deepEqual(Readout.report(msg, undefined, { 2: 1 }, { 2: MAN }).columns[1].title, "The clone, a woman");
});

// (creatures 5, design 11) The clone's log and the report in its kind's
// words: Creature's rows.
test("each_kind_is_told_in_its_own_words", () => {
  load(["creature.js"]);
  const { Creature } = window;
  const row = (k) => Creature.row(k);
  const ev = (o) => ({ kind: "wound", part: 12, size: 900, cls: 1, artery: true, inner: false, severed: false, spilled: false, plugged: false, ...o });
  // the blood: a man's spurts, an undead's oozes dark, an automaton's oil, a skeleton nothing
  assert.equal(Readout.seen(ev({})).one, "Blood spurts from its left leg.");
  assert.equal(Readout.seen(ev({}), 0, row(Creature.ORC)).one, "Blood spurts from its left leg.");
  assert.equal(Readout.seen(ev({}), 0, row(Creature.UNDEAD)).one, "Dark blood oozes from its left leg.");
  assert.equal(Readout.seen(ev({}), 1, row(Creature.UNDEAD)).one, "Dark blood oozes from her left leg.");
  assert.equal(Readout.seen(ev({}), 0, row(Creature.AUTOMATON)).one, "Oil spurts from its left leg.");
  assert.equal(Readout.seen(ev({}), 0, row(Creature.SKELETON)), null);
  // parts off
  assert.equal(Readout.seen(ev({ severed: true }), 0, row(Creature.UNDEAD)).one, "Its left leg comes off. It drags itself after you.");
  assert.equal(Readout.seen(ev({ severed: true, part: 5 }), 0, row(Creature.UNDEAD)).one, "Its left forearm comes off. It keeps coming.");
  assert.equal(Readout.seen(ev({ severed: true, part: 5 }), 0, row(Creature.SKELETON)).one, "Its left forearm falls away. It keeps coming.");
  assert.equal(Readout.seen(ev({ severed: true, part: 1 }), 0, row(Creature.SKELETON)).one, "Its skull flies off. It turns toward the sound.");
  assert.equal(Readout.seen(ev({ severed: true, part: 5 })).one, "Its left forearm comes off.");
  // bones, frames, jams
  const brk = (level) => ({ kind: "break", part: 9, segment: 0, level });
  assert.equal(Readout.seen(brk(2), 0, row(Creature.SKELETON)).one, "Bone splinters in its right arm.");
  assert.equal(Readout.seen(brk(3), 0, row(Creature.AUTOMATON)).one, "Its right arm locks.");
  assert.equal(Readout.seen(brk(2)).one, "Its right arm hangs wrong.");
  assert.equal(Readout.seen({ kind: "woozy" }, 0, row(Creature.AUTOMATON)).one, "It is leaking oil. It slows.");
  assert.equal(Readout.seen({ kind: "woozy" }), null);
  // heard
  const blow = Readout.blow({ target: 2, by: 1, weapon: "mace", contact: "blunt", parts: [2], own: true });
  assert.equal(Readout.heard(blow, true, 0, row(Creature.SKELETON)).one, "You hear bone clatter behind you.");
  assert.equal(Readout.heard(blow, false, 0, row(Creature.AUTOMATON)).one, "You hear metal ring.");
  assert.equal(Readout.heard(blow, false).one, "You hear a blow land.");
  // the report: the slots' words and how it ended
  const h = (part, reached, what = 2, broke = 0) => ({ body: 2, seq: 1, agoMs: 0, by: 1, weapon: "mace", attack: "heavy", variant: "swing", cause: "blow", part, what, reached, broke, severed: 0, stopped: 0 });
  const rep = (kind, harm, death) => Readout.report({ deaths: new Map(death ? [[2, death]] : []), harms: [harm] }, undefined, {}, { 2: row(kind) }).columns[1];
  const auto = rep(Creature.AUTOMATON, h(2, (1 << 5) | (1 << 3)), { cause: "brain", weapon: "mace", contact: "blunt" });
  assert.equal(auto.title, "The clone, an automaton");
  assert.deepEqual(auto.lines, ["A blow to the chest by the mace: into the core."]);
  assert.equal(auto.killed, "Its core was smashed.");
  assert.equal(rep(Creature.AUTOMATON, h(5, 1 << 3, 2, 3), { cause: "bled", weapon: "mace" }).killed, "Its oil ran out. It seized.");
  assert.deepEqual(rep(Creature.AUTOMATON, h(5, 1 << 3, 2, 3), null).lines, ["A blow to the left forearm by the mace: jammed the forearm."]);
  assert.deepEqual(rep(Creature.AUTOMATON, h(5, 1 << 12, 1), null).lines, ["A cut to the left forearm by the mace: opened an oil line."]);
  assert.equal(rep(Creature.SKELETON, h(2, 1 << 5, 3), { cause: "brain", weapon: "dagger", contact: "piercing" }).killed, "The light behind its ribs went out.");
  assert.deepEqual(rep(Creature.SKELETON, h(2, 1 << 5, 3), null).lines, ["A stab to the chest by the mace: into the core."]);
  // (firearms) a round's wound reads as a shot, not a stab "by the round"
  assert.deepEqual(rep(Creature.SKELETON, { ...h(2, 1 << 5, 3), weapon: "round" }, null).lines, ["A shot to the chest: into the core."]);
  assert.equal(rep(Creature.UNDEAD, h(0, 1 << 5), { cause: "brain", weapon: "mace", contact: "blunt" }).killed, "Its skull was crushed.");
  assert.equal(rep(Creature.UNDEAD, h(0, 1 << 5), { cause: "head", weapon: "axe" }).killed, "Its head came off.");
  assert.equal(rep(Creature.HUMAN, h(0, 1 << 5), { cause: "head", weapon: "axe" }).killed, "Decapitated by a axe.");
});

// Fix-ups, call 5: ribs and the skull, told as a limb's break is.
test("ribs_and_the_skull_are_told", () => {
  const prev = base({ breaks: [] });
  const next = base({ breaks: [{ part: 2, segment: 3, level: 2 }, { part: 2, segment: 4, level: 2 }, { part: 0, segment: 0, level: 1 }] });
  const evs = Readout.changes(prev, next);
  assert.deepEqual(words(evs, Readout.felt), ["A rib snaps. It hurts to breathe.", "A rib snaps. It hurts to breathe.", "Something cracks in your skull."]);
  const log = Readout.create();
  for (const ev of evs) Readout.push(log, Readout.felt(ev), 1000, K);
  assert.deepEqual(Readout.shown(log, 1000, K).map((l) => l.text), ["Two ribs snap. It hurts to breathe.", "Something cracks in your skull."]);
  // the clone's: its ribs heard, a crack in its skull not seen
  assert.deepEqual(words(evs, (e) => Readout.seen(e)), ["Its ribs crack.", "Its ribs crack."]);
  const crushed = Readout.changes(next, base({ breaks: [...next.breaks.slice(0, 2), { part: 0, segment: 0, level: 2 }] }));
  assert.deepEqual(words(crushed, Readout.felt), ["Your skull caves in."]);
  assert.deepEqual(words(crushed, (e) => Readout.seen(e)), ["Its skull caves in."]);
  // the report: how many ribs, the skull
  const msg = Net.decode([
    "report",
    "h 2 0 8000 1 mace heavy swing blow 2 2 15 0 0 0",
    "h 2 1 7000 1 mace heavy swing blow 2 2 15 34 0 0",
    "h 2 2 6000 1 mace heavy swing blow 0 2 15 1 0 0",
    "h 2 3 5000 1 mace heavy swing blow 0 2 15 2 0 0",
    "",
  ].join("\n"));
  const lines = Readout.report(msg).columns[1].lines;
  assert.deepEqual(lines, [
    "A blow to the chest by the mace: to the bone.",
    "A blow to the chest by the mace: crushed the muscle, broke two ribs.",
    "A blow to the head by the mace: crushed the muscle, cracked the skull.",
    "A blow to the head by the mace: crushed the muscle, crushed the skull.",
  ]);
});
