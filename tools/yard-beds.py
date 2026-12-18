#!/usr/bin/env python3
"""Give the yard's high floors a bed of stone under them (Ed, 2026-12-18:
"rather than appear solid, made of many layers of ancient stone, [they] end
up looking paper thin").

The walkway, the high ring, the spokes and the keep's floor and roof were one
300 mm course of big flags, so a grenade (blast.rs: it digs a bowl
`CRATER_MM` deep) blew a clean hole through them into the air under. This:

- re-lays each of those slabs in smaller flags (`FLAG` mm), so a blast takes
  a ragged handful of them, not four 1.5 m slabs;
- deepens each slab's course to `TOP` and lays a bed under it (`<slab>-bed`,
  in courses of `COURSE`) down to `DEEPER` under the slab's old underside,
  so one grenade leaves a crater in the stone and only a second on the same
  spot breaks through;
- moves what hung or sat just under the slabs down by `DEEPER`, so it meets
  the bed's underside as it met the slab's: the piers' capitals, the
  walkway's arches and ribs, the wall caps, the chains with their cages and
  skulls.

- cuts every block longer than `LONGEST` across (the worn lips, rims and
  parapets were laid as one block each, up to 96 m long, so a burst that
  touched one took the whole edge of a bridge) into blocks no longer than
  that: the faces drawn are the same (a face inside its own part is not).

The keep's roof over its stair (keep-roof-w2..w4) and its upper storeys keep
their thin floors: a bed there would take the stair's headroom.

One-shot: it refuses a yard that already has beds.

    python3 tools/yard-beds.py game/models

Rerun tools/yard-collars.py after it if cut parts changed (they don't here).
"""
import re
import sys

DEEPER = 700  # mm the slab and its bed reach under the slab's old underside
TOP = 400  # mm the slab's own course, now (was 300): a top buried 300 mm or
# less under another is a place on the bots' map (Nav), so no course under
# the walking top may end within 300 mm of it
COURSE = 300  # mm a bed course
BED_BLOCK = 1000  # mm a bed stone across
FLAG = 750  # mm a slab flag across (was 1250..1750)
SLABS = re.compile(r"^(walk-[nsew]|ring-[nsew]|spoke-[nsew]|keep-floor|keep-roof-e|keep-roof-sw)$")
HEAD = "# ---- beds: the high floors laid on stone, not one thin course (tools/yard-beds.py) ----"
# parts moved down whole (an arch, a chain and what hangs from it)
WHOLE = re.compile(r"^(vault-\d+|rib-\d+|chain-\d+|cage-\d+|skull-\d+)$")
# parts whose boxes just under a slab move down (a capital, a wall's cap)
UNDER = re.compile(r"^(pier-\d+-capital|ring-pier-\d+-capital|spoke-pier-\d+-capital|keep-pillar-[nsew]+-capital|under-wall-[nsew]-cap)$")
LONGEST = 3000  # mm the longest a block may be across
WINDOW = 1200  # mm under a slab's underside a box's top may be, to move


def nums(w):
    return [int(v) for v in w[3:9]]


def main(folder):
    files = ["yard.txt", "yard-columns.txt", "yard-vaults.txt"]
    text = {f: open(f"{folder}/{f}").read().split("\n") for f in files}
    if HEAD in text["yard.txt"]:
        sys.exit("yard-beds: the yard has its beds already")
    slabs = []
    yard = text["yard.txt"]
    for i, l in enumerate(yard):
        w = l.split()
        if len(w) == 14 and w[0] == "box" and SLABS.match(w[1]):
            b = nums(w)
            slabs.append((w[1], w[2], b, int(w[12])))
            # (re-laid in smaller flags, its course TOP deep)
            w[4] = str(b[4] - TOP)
            w[9], w[10], w[11] = str(FLAG), str(TOP), str(FLAG)
            yard[i] = " ".join(w)

    def bed_under(b):
        """The slab whose underside is just over box b: (slab box) or None."""
        for _, _, s, _ in slabs:
            if b[0] < s[3] + 600 and b[3] > s[0] - 600 and b[2] < s[5] + 600 and b[5] > s[2] - 600 and s[1] - WINDOW < b[4] <= s[1] + 1:
                return s
        return None

    # the parts to move whole: any box under a slab moves its group (a
    # chain moves its cage and skull: the same number)
    whole = set()
    for f in files:
        for l in text[f]:
            w = l.split()
            if len(w) >= 9 and w[0] in ("box", "grid") and WHOLE.match(w[1]) and bed_under(nums(w)):
                whole.add(w[1])
    for n in list(whole):
        m = re.match(r"^chain-(\d+)$", n)
        if m:
            whole.update({f"cage-{m.group(1)}", f"skull-{m.group(1)}"})
    moved = 0
    for f in files:
        for i, l in enumerate(text[f]):
            w = l.split()
            if len(w) < 9 or w[0] not in ("box", "grid"):
                continue
            if w[1] in whole or (UNDER.match(w[1]) and bed_under(nums(w))):
                w[4] = str(int(w[4]) - DEEPER)
                w[7] = str(int(w[7]) - DEEPER)
                text[f][i] = " ".join(w)
                moved += 1
    cut = 0
    for f in files + ["yard-garden.txt", "yard-statues.txt"]:
        if f not in text:
            text[f] = open(f"{folder}/{f}").read().split("\n")
        for i, l in enumerate(text[f]):
            w = l.split()
            if len(w) == 14 and w[0] == "box" and (int(w[9]) > LONGEST or int(w[11]) > LONGEST):
                w[9], w[11] = str(min(int(w[9]), LONGEST)), str(min(int(w[11]), LONGEST))
                text[f][i] = " ".join(w)
                cut += 1
    files = files + ["yard-garden.txt", "yard-statues.txt"]
    while yard and yard[-1] == "":
        yard.pop()
    yard += ["", HEAD]
    for name, mat, b, bond in slabs:
        yard.append(f"box {name}-bed {mat} {b[0]} {b[1] - DEEPER} {b[2]} {b[3]} {b[4] - TOP} {b[5]} {BED_BLOCK} {COURSE} {BED_BLOCK} 2 0")
    yard.append("")
    for f in files:
        open(f"{folder}/{f}", "w").write("\n".join(text[f]))
    print(f"yard-beds: {len(slabs)} slabs re-laid and bedded, {moved} lines moved down {DEEPER} mm, {len(whole)} parts whole, {cut} long blocks cut to {LONGEST} mm")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "game/models")
