#!/usr/bin/env python3
"""Count reads from verified checkpoint blocks during one untimed combat replay."""

import argparse
from collections import Counter
import csv
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def counts(lines):
    # Report only probes in the shot. Setup, checkpoint, and the later
    # verification of combat state can all access the same blocks.
    state = "before"
    hits = old = new = anchors = 0
    blocks = Counter()
    for line in lines:
        if line == "feeds: start" and state == "before":
            state = "shot"
        elif line == "feeds: end" and state == "shot":
            state = "done"
        elif line.startswith("feeds:"):
            raise ValueError(f"unexpected marker {line}")
        elif state == "shot" and line.startswith("probe "):
            number, offset, linear, indexed, tests, found = map(int, line.split()[1:])
            if not 0 <= indexed <= linear or tests < 0 or found not in (0, 1):
                raise ValueError(f"invalid probe {line}")
            blocks[number, offset] += 1
            old += linear
            new += indexed
            anchors += tests
            hits += found
    if state != "done" or not blocks:
        raise ValueError("expected a complete replay with checkpoint probes")
    return blocks.total(), hits, len(blocks), max(blocks.values()), old, new, anchors


def run(binary, case):
    with tempfile.TemporaryDirectory() as root:
        env = dict(os.environ, CLASH_REPLAY_SESSION="1", CLASH_REPLAY_FEEDS="1",
                   CLASH_REPLAY_STORE=root, CLASH_REPLAY_CHECKPOINT="default")
        flags = [] if case == "chain" else ["--" + case]
        result = subprocess.run([binary, *flags], env=env, text=True,
                                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    if result.returncode:
        raise RuntimeError(result.stderr[-2000:])
    return counts(result.stderr.splitlines())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path, help="perf-chain built with seek-audit")
    args = parser.parse_args()
    out = csv.writer(sys.stdout, lineterminator="\n")
    out.writerow(["case", "probes", "found", "distinct_blocks", "most_probes_one_block",
                  "linear_entries", "indexed_entries", "anchor_comparisons"])
    for case in ("chain", "nearby", "crossfire"):
        out.writerow([case, *run(args.binary.resolve(), case)])
