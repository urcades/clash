#!/usr/bin/env python3
"""Time the primary commit and the rest of the burst with idle Fold3 subscribers."""

import argparse
import csv
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

import checkpoint

PUBLISH = re.compile(r"stats: publish primary=(\d+) later=(\d+) commits=(\d+) receivers=(\d+) bytes=(\d+) deliveries=(\d+) changes=(\d+) opening=(\d+)")
RECEIVER = re.compile(r"stats: receiver table=(\w+) deliveries=(\d+) changes=(\d+) opening=(\d+)")


def publication(lines, mode, elapsed):
    result, = [m.groups() for s in lines if (m := PUBLISH.fullmatch(s))]
    first, later, commits, receivers, queued, *totals = map(int, result)
    if first + later != elapsed or commits < 1 or receivers != (36 if mode == "hub" else 0):
        raise ValueError(f"incomplete {mode} replay")
    tables = {}
    count = 0
    for line in lines:
        if match := RECEIVER.fullmatch(line):
            name, *metrics = match.groups()
            values = tuple(map(int, metrics))
            copies, prior = tables.get(name, (0, values))
            if prior != values or values[2] > values[1] or values[0] > commits:
                raise ValueError(f"inconsistent deliveries for {name}")
            tables[name] = copies + 1, values
            count += 1
    summed = [sum(n * vals[i] for n, vals in tables.values()) for i in range(3)]
    if count != receivers or summed != totals:
        raise ValueError("incomplete subscriber totals")
    return commits, tables, (first, later, queued)


def sample(binary, case, storage, mode):
    with tempfile.TemporaryDirectory() as root:
        env = dict(os.environ, CLASH_REPLAY_SESSION="1", CLASH_REPLAY_SCHED="1",
                   CLASH_REPLAY_STORE=root, CLASH_REPLAY_PUBLISH=mode)
        if storage == "wal":
            env.pop("CLASH_REPLAY_CHECKPOINT", None)
        else:
            env["CLASH_REPLAY_CHECKPOINT"] = storage
        flags = [] if case == "chain" else ["--" + case]
        lines = subprocess.check_output([binary, *flags], env=env, text=True).splitlines()
    key, log, timing = checkpoint.parse(lines, case, storage)
    commits, tables, metrics = publication(lines, mode, int(timing[0]))
    return (*key, commits, timing[-1]), log, tables, (*metrics, *timing[:3])


def run(binary, pairs, times, counts):
    names = ["bare", "hub"]
    fields = ["primary_us", "later_us", "queued_bytes", "us", "cpu_us", "runnable_us"]
    times.writerow(["storage", "pair", "first", "case", "hits", "order", "state", "commits",
                    "final_wal_bytes", *(name + "_" + k for name in names for k in fields)])
    counts.writerow(["case", "table", "receivers", "deliveries_each", "changes_each", "opening_each"])
    for case in checkpoint.HITS:
        expected = feeds = None
        for storage in ["wal", "default"]:
            signature = None
            for pair in range(pairs + 1):
                order = names if pair % 2 else names[::-1]
                results = {}
                for name in order:
                    key, log, tables, metrics = sample(binary, case, storage, name)
                    if expected is None:
                        expected = (key[:-1], log)
                    if signature is None:
                        signature = key
                    if key != signature or expected != (key[:-1], log):
                        raise ValueError(f"changed combat result in {case} {storage} {name}")
                    if name == "hub":
                        if feeds is None:
                            feeds = tables
                            for field, (copies, totals) in tables.items():
                                counts.writerow([case, field, copies, *totals])
                        elif feeds != tables:
                            raise ValueError(f"changed delivery counts in {case} {storage}")
                    results[name] = metrics
                if pair:
                    times.writerow([storage, pair, order[0], *key, *results["bare"], *results["hub"]])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("--counts", type=Path, required=True)
    parser.add_argument("--pairs", type=int, default=12)
    args = parser.parse_args()
    if args.pairs < 2 or args.pairs % 2:
        parser.error("expected a positive even number of pairs")
    with args.counts.open("w", newline="") as output:
        run(args.binary.resolve(), args.pairs, csv.writer(sys.stdout, lineterminator="\n"),
            csv.writer(output, lineterminator="\n"))
