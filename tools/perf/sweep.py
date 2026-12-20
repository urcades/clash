#!/usr/bin/env python3
"""Compare perf-chain builds on identical nearby grenade patterns (Linux).

Each process runs the same 16 seeds in order. Keep the blow log in the check
alongside the transaction and final-state fingerprints. An extra untimed pair
per pose checks repeatability and warms the filesystem cache.
"""

import argparse
import csv
import os
import re
import subprocess
import sys

REPLAY = re.compile(r"stats: replay cpu=(\d+)µs runnable=(\d+)µs")
TIME = re.compile(r"stats: sweep us=(\d+)")
SEED = re.compile(r"seed=(\d+) bursts=(\d+) hits=(\d+) order=([0-9a-f]{16}) state=([0-9a-f]{16})")


def parse(lines):
    records = []
    blows = []
    counters = elapsed = None
    for line in lines:
        if line.startswith("blow: "):
            blows.append(line)
        elif match := REPLAY.fullmatch(line):
            if counters is not None:
                raise ValueError("duplicate scheduler counters")
            counters = match.groups()
        elif match := TIME.fullmatch(line):
            if elapsed is not None:
                raise ValueError("duplicate elapsed time")
            elapsed = match[1]
        elif match := SEED.fullmatch(line):
            if counters is None or elapsed is None or len(blows) != int(match[3]):
                raise ValueError(f"missing timings or incomplete blow log at {line}")
            records.append((match.groups(), blows, (elapsed, *counters)))
            blows = []
            counters = elapsed = None
    if len({s[0] for s, _, _ in records}) != 16 or len(records) != 16 or blows or counters or elapsed:
        raise ValueError("expected exactly 16 complete, distinct seeds")
    return records


def run(binary, flag):
    out = subprocess.check_output(
        [binary, "--nearby", flag],
        env=dict(os.environ, CLASH_REPLAY_SESSION="1", CLASH_REPLAY_SCHED="1"),
        encoding="utf-8",
    )
    return parse(out.splitlines())


def compare(before, after, pairs, writer):
    writer.writerow(["case", "pair", "seed", "bursts", "hits", "order", "state",
                     "before_us", "before_cpu_us", "before_runnable_us",
                     "after_us", "after_cpu_us", "after_runnable_us"])
    for case, flag in [("nearby", "--sweep"), ("moving", "--posed-sweep")]:
        reference = None
        for pair in range(pairs + 1):
            builds = [after, before] if pair % 2 else [before, after]
            results = [run(exe, flag) for exe in builds]
            if pair % 2:
                results.reverse()
            if reference is None:
                reference = results[0]
            for (signature, blows, _), old, new in zip(reference, *results, strict=True):
                if old[:2] != (signature, blows) or new[:2] != (signature, blows):
                    raise ValueError(f"changed outcome or blow order in {case} pair {pair} seed {signature[0]}")
                if pair:
                    writer.writerow([case, pair, *signature, *old[2], *new[2]])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before")
    parser.add_argument("after")
    parser.add_argument("--pairs", type=int, default=4)
    args = parser.parse_args()
    if args.pairs < 1:
        parser.error("--pairs must be positive")
    compare(args.before, args.after, args.pairs, csv.writer(sys.stdout, lineterminator="\n"))
