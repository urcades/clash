#!/usr/bin/env python3
"""Compare three or four builds in balanced order. See docs/performance-fold-feeds.md."""

import argparse
import csv
import itertools
import os
from pathlib import Path
import re
import subprocess
import sys

import checkpoint
import sweep
import volley

BUILDS = ("reference", "empty", "unused")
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


def disk(root, name, *, storage=False):
    records = []
    for mode in ("wal", "default"):
        key, log, metrics = checkpoint.run(root / "perf-chain", name, mode)
        if records and (key, log) != (records[0][0][1:1 + len(key)], records[0][1]):
            raise ValueError(f"{name} changed after a checkpoint")
        # WAL bytes must agree between builds in the same store mode.
        # Include them in the signature only when storage is requested.
        if storage:
            records.append(((mode, *key, *metrics[3:7], metrics[8]), log, (*metrics[:3], metrics[7])))
        else:
            records.append(((mode, *key), log, metrics[:3]))
    return records


def store(root, name):
    return disk(root, name, storage=True)


def writes(root, _):
    lines = subprocess.check_output([root / "feeds"], encoding="utf-8")
    records = []
    for changed, used, ns in csv.reader(lines.splitlines()):
        records.append(((int(changed), int(used)), None, (int(ns),)))
    if [r[0] for r in records] != [(1, 4), (8, 4), (68, 4), (68, 68)]:
        raise ValueError("unexpected set of write cases")
    return records


def compare(roots, run, case, repeats, writer):
    if len(roots) == 4:
        # A Williams design balances position and the preceding build
        # in four trials. A full permutation cycle would require 24.
        labels = list(roots)
        orders = [tuple(labels[(i + shift) % 4] for i in (0, 1, 3, 2)) for shift in range(4)]
    else:
        orders = tuple(itertools.permutations(roots))
    reference = None
    for trial in range(repeats + 1):
        order = orders[(trial - 1) % len(orders)]
        samples = {}
        for build in order:
            rows = run(roots[build], case)
            if reference is None:
                reference = rows
            for (key, log, _), sample in zip(reference, rows, strict=True):
                if sample[:2] != (key, log):
                    raise ValueError(f"{case} trial {trial}, {build} changed output for {key}")
            samples[build] = rows
        if trial:  # warm and check every build once
            for i, (key, _, _) in enumerate(reference):
                writer.writerow([trial, "/".join(order), *key,
                                 *(value for b in roots for value in samples[b][i][2])])


def live(roots, seed, repeats, stream, pattern_start=None, nearby_only=False):
    orders = tuple(itertools.permutations(roots))
    writer = None
    cases = ("3,0,1040",) if nearby_only else ("2,0,1040", "2,3,1040", "3,0,1040")
    for trial in range(repeats):
        options = {} if pattern_start is None else {"pattern": pattern_start + trial}
        for index, case in enumerate(cases):
            # Rotate the scenario's first build as well as the order within
            # its triplet. All six permutations run once per six trials.
            order = orders[(trial + 2 * index) % len(orders)]
            for name in order:
                row = volley.run(name, trial + 1, roots[name] / "duel", seed, case, True,
                                 90, None, nearby=case.startswith("3,"), **options)
                row.setdefault("nearby", 0)
                row["execution_order"] = "/".join(order)
                if writer is None:
                    writer = csv.DictWriter(stream, fieldnames=list(row), lineterminator="\n")
                    writer.writeheader()
                writer.writerow(row)
                stream.flush()


if __name__ == "__main__":
    programs = {
        "primary": (fixed, ["primary"], ["case", "hits", "shattered", "order", "state"]),
        "fixed": (fixed, ["primary", "fragments", "chain", "nearby", "crossfire"],
                  ["case", "hits", "shattered", "order", "state"]),
        "varied": (varied, ["nearby", "moving"], ["case", "seed", "bursts", "hits", "order", "state"]),
        "disk": (disk, checkpoint.HITS, ["store", "case", "hits", "order", "state"]),
        "store": (store, checkpoint.HITS,
                  ["store", "case", "hits", "order", "state", "tables", "block_bytes",
                   "index_bytes", "seed_wal_bytes", "final_wal_bytes"]),
        "writes": (writes, ["writes"], ["changed_tables", "tables_with_children"]),
    }
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=[*programs, "live"])
    parser.add_argument("--seed", type=Path, help="perf-seed executable for live matches")
    parser.add_argument("roots", type=Path, nargs=3, metavar="DIRECTORY")
    parser.add_argument("--builds", nargs=3, default=BUILDS, metavar="LABEL",
                        help="three distinct CSV labels in directory order")
    parser.add_argument("--fourth", nargs=2, metavar=("LABEL", "DIRECTORY"),
                        help="add a fourth build to replays using four balanced orders")
    parser.add_argument("--repeats", type=int)
    parser.add_argument("--pattern-start", type=int, metavar="N",
                        help="live only, use the same hand grenade pattern in each triplet")
    parser.add_argument("--nearby-only", action="store_true",
                        help="live only, run just the three-player layout")
    args = parser.parse_args()
    if args.mode != "live" and (args.nearby_only or args.pattern_start is not None):
        parser.error("--pattern-start and --nearby-only require live mode")
    labels = list(args.builds)
    if args.fourth:
        if args.mode == "live":
            parser.error("--fourth is only supported for offline comparisons")
        labels.append(args.fourth[0])
        args.roots.append(Path(args.fourth[1]))
    if len(set(labels)) != len(labels) or not all(re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_-]*", b) for b in labels):
        parser.error("--builds and --fourth require distinct CSV labels in directory order")
    cycle = 4 if args.fourth else 6
    if args.repeats is None:
        args.repeats = cycle
    if args.repeats < 1 or args.repeats % cycle:
        parser.error(f"--repeats must be a positive multiple of {cycle}")
    roots = {b: path.resolve() for b, path in zip(labels, args.roots, strict=True)}
    if args.mode == "live":
        if not args.seed or not all(os.access(p, os.X_OK) and p.is_file()
                                    for p in [args.seed, *(root / "duel" for root in roots.values())]):
            parser.error("live requires --seed and three directories containing duel executables")
        if args.pattern_start is not None and not 0 <= args.pattern_start <= 2**64 - args.repeats:
            parser.error("every pattern must fit in u64")
        live(roots, args.seed, args.repeats, sys.stdout, args.pattern_start, args.nearby_only)
        sys.exit(0)
    writer = csv.writer(sys.stdout, lineterminator="\n")
    program, cases, fields = programs[args.mode]
    metrics = ["ns_per_write"] if program is writes else ["us", "cpu_us", "runnable_us"]
    if program is store:
        metrics.append("cache_bytes")
    writer.writerow(["trial", "execution_order", *fields, *(f"{b}_{k}" for b in roots for k in metrics)])
    for case in cases:
        compare(roots, program, case, args.repeats, writer)
