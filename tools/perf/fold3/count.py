#!/usr/bin/env python3
"""Summarize stderr of the count build's perf-chain, with CLASH_REPLAY_FEEDS=1."""

import csv
from pathlib import Path
import re
import sys

FEED = re.compile(r"feeds: total=(\d+) opened=(\d+) staged=(\d+)")


def counts(lines):
    active = False
    for line in lines:
        line = line.rstrip()
        if line == "feeds: start" and not active:
            active = True
            runs = feeds = opened = staged = 0
        elif line == "feeds: end" and active and runs:
            active = False
            yield runs, feeds, opened, staged
        elif line in ("feeds: start", "feeds: end"):
            raise ValueError("unbalanced or empty replay")
        elif active and line.startswith("feeds: "):
            match = FEED.fullmatch(line)
            if not match:
                raise ValueError(line)
            n, handles, changes = map(int, match.groups())
            if handles > n or changes > n:
                raise ValueError(line)
            runs += 1
            feeds += n
            opened += handles
            staged += changes
    if active:
        raise ValueError("truncated replay")


if __name__ == "__main__":
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["file", "replay", "runs", "feeds", "handles_opened", "nonempty"])
    for name in sys.argv[1:]:
        path = Path(name)
        with path.open() as stream:
            rows = list(counts(stream))
        if not rows:
            raise ValueError(f"No instrumented replays in {name}")
        for i, row in enumerate(rows, 1):
            writer.writerow([path.name, i, *row])
