#!/usr/bin/env python3
"""Alternate the standalone checkpoint probe against two builds of Fold3."""

import argparse
import csv
from pathlib import Path
import subprocess
import sys
import tempfile


def run(binary):
    with tempfile.TemporaryDirectory() as root:
        out = subprocess.check_output([binary, Path(root) / "store"], text=True)
    rows = list(csv.reader(out.splitlines()))
    if [r[0] for r in rows] != ["ascending", "scattered", "miss"]:
        raise ValueError(f"unexpected checkpoint output from {binary}")
    return [(name, int(elapsed), int(cache)) for name, elapsed, cache in rows]


def compare(before, after, pairs, writer):
    writer.writerow(["pair", "first", "pattern", "before_ns", "after_ns",
                     "before_cache_bytes", "after_cache_bytes"])
    for i in range(pairs + 1):
        builds = [before, after] if i % 2 else [after, before]
        results = [run(binary) for binary in builds]
        if not i:
            continue
        if not i % 2:
            results.reverse()
        for (name, a, space_a), (_, b, space_b) in zip(*results, strict=True):
            writer.writerow([i, "before" if i % 2 else "after", name, a, b, space_a, space_b])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--pairs", type=int, default=12)
    args = parser.parse_args()
    if args.pairs < 1:
        parser.error("expected a positive number of pairs")
    compare(args.before.resolve(), args.after.resolve(), args.pairs,
            csv.writer(sys.stdout, lineterminator="\n"))
