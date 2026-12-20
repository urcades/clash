#!/usr/bin/env python3
"""Compare three builds in balanced order. See docs/performance-fold-feeds.md."""

import argparse
import csv
import itertools
import os
from pathlib import Path
import re
import subprocess
import sys

import sweep

BUILDS = ("reference", "empty", "unused")
ORDERS = tuple(itertools.permutations(BUILDS))
CASE = re.compile(r"case=(\w+) hits=(\d+)(?: shattered=(\d+))? order=([a-f0-9]{16}) state=([a-f0-9]{16}) us=(\d+)")
HITS = {"standing": 1, "stepping": 1, "turning": 1, "bare": 60, "power": 60,
        "chain": 123, "nearby": 285, "crossfire": 489}


def fixed(root, name):
    flags = ["--" + name] if name in ("nearby", "crossfire") else []
    binary = root / ("perf-chain" if flags else "perf-" + name)
    lines = subprocess.check_output([binary, *flags], encoding="utf-8",
                                    env=dict(os.environ, CLASH_REPLAY_SESSION="1", CLASH_REPLAY_SCHED="1"))
    records = []
    counters = None
    for line in lines.splitlines():
        if match := sweep.REPLAY.fullmatch(line):
            if counters:
                raise ValueError("duplicate scheduler counters")
            counters = match.groups()
        elif match := CASE.fullmatch(line):
            case, hits, lost, order, state, us = match.groups()
            if not counters or int(hits) != HITS[case] or (int(hits) == 1 and not int(lost or 0)):
                raise ValueError(line)
            records.append(((case, hits, lost or "", order, state), None, (us, *counters)))
            counters = None
    expected = {"primary": ["standing", "stepping", "turning"], "fragments": ["bare", "power"]}
    if counters or [r[0][0] for r in records] != expected.get(name, [name]):
        raise ValueError(f"invalid {name} recording")
    return records


def varied(root, name):
    flag = "--sweep" if name == "nearby" else "--posed-sweep"
    return [((name, *signature), blows, times)
            for signature, blows, times in sweep.run(root / "perf-chain", flag)]


def writes(root, _):
    lines = subprocess.check_output([root / "feeds"], encoding="utf-8")
    records = []
    for changed, used, ns in csv.reader(lines.splitlines()):
        records.append(((int(changed), int(used)), None, (int(ns),)))
    if [r[0] for r in records] != [(1, 4), (8, 4), (68, 4), (68, 68)]:
        raise ValueError("unexpected set of write cases")
    return records


def compare(roots, run, case, repeats, writer):
    reference = None
    for trial in range(repeats + 1):
        order = ORDERS[(trial - 1) % len(ORDERS)]
        samples = {}
        for build in order:
            rows = run(roots[build], case)
            if reference is None:
                reference = rows
            for (key, log, _), sample in zip(reference, rows, strict=True):
                if sample[:2] != (key, log):
                    raise ValueError(f"{case} trial {trial}, {build} changed output for {key}")
            samples[build] = rows
        if trial:  # first triplet warms and checks all three
            for i, (key, _, _) in enumerate(reference):
                writer.writerow([trial, "/".join(order), *key,
                                 *(value for b in BUILDS for value in samples[b][i][2])])


if __name__ == "__main__":
    programs = {
        "fixed": (fixed, ["primary", "fragments", "chain", "nearby", "crossfire"],
                  ["case", "hits", "shattered", "order", "state"]),
        "varied": (varied, ["nearby", "moving"], ["case", "seed", "bursts", "hits", "order", "state"]),
        "writes": (writes, ["writes"], ["changed_tables", "tables_with_children"]),
    }
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=programs)
    for build in BUILDS:
        parser.add_argument(build, type=Path)
    parser.add_argument("--repeats", type=int, default=6)
    args = parser.parse_args()
    if args.repeats < 1 or args.repeats % len(ORDERS):
        parser.error("--repeats must be a positive multiple of six")
    writer = csv.writer(sys.stdout, lineterminator="\n")
    program, cases, fields = programs[args.mode]
    metrics = ["ns_per_write"] if program is writes else ["us", "cpu_us", "runnable_us"]
    writer.writerow(["trial", "execution_order", *fields, *(f"{b}_{k}" for b in BUILDS for k in metrics)])
    for case in cases:
        compare({b: getattr(args, b).resolve() for b in BUILDS}, program, case, args.repeats, writer)
