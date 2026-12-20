#!/usr/bin/env python3
"""Compare fresh and checkpointed disposable saves in perf-chain on Linux."""

import argparse
import csv
import itertools
import os
import re
import subprocess
import sys
import tempfile

from sweep import REPLAY

SEED = re.compile(r"stats: seed tables=(\d+) block=(\d+) index=(\d+) wal=(\d+)")
RESULT = re.compile(r"stats: result cache=(\d+) wal=(\d+)")
CASE = re.compile(r"case=(\w+) hits=(\d+) order=([0-9a-f]{16}) state=([0-9a-f]{16}) us=(\d+)")
HITS = {"chain": 123, "nearby": 285, "crossfire": 489}
ORDERS = tuple(itertools.permutations(("wal", "default", "512")))


def parse(lines, case, mode):
    def one(pattern):
        values = [match.groups() for line in lines if (match := pattern.fullmatch(line))]
        if len(values) != 1:
            raise ValueError(f"expected one {pattern.pattern}")
        return values[0]

    name, hits, order, state, us = one(CASE)
    log = [line for line in lines if line.startswith("blow: ")]
    if name != case or int(hits) != HITS[case] or len(log) != int(hits):
        raise ValueError(f"unexpected or incomplete {case} replay")
    seed = one(SEED)
    expected = ("0" if mode == "wal" else "1", "512" if mode == "512" else "4096")
    if seed[:2] != expected:
        raise ValueError(f"wrong storage settings for {mode}: {seed}")
    return (name, hits, order, state), log, (us, *one(REPLAY), *seed, *one(RESULT))


def run(binary, case, mode):
    with tempfile.TemporaryDirectory() as root:
        env = dict(os.environ, CLASH_REPLAY_STORE=root, CLASH_REPLAY_SESSION="1", CLASH_REPLAY_SCHED="1")
        env.pop("CLASH_REPLAY_CHECKPOINT", None)
        if mode != "wal":
            env["CLASH_REPLAY_CHECKPOINT"] = mode
        flags = [] if case == "chain" else ["--" + case]
        out = subprocess.check_output([binary, *flags], env=env, encoding="utf-8")
        return parse(out.splitlines(), case, mode)


def compare(binary, repeats, writer):
    writer.writerow(["trial", "execution_order", "mode", "case", "hits", "order", "state",
                     "us", "cpu_us", "runnable_us", "tables", "block_bytes", "index_bytes",
                     "seed_wal_bytes", "cache_bytes", "final_wal_bytes"])
    for case in HITS:
        reference = None
        for trial in range(repeats + 1):
            order = ORDERS[(trial - 1) % len(ORDERS)]
            for mode in order:
                key, log, metrics = run(binary, case, mode)
                if reference is None:
                    reference = (key, log)
                if (key, log) != reference:
                    raise ValueError(f"{case} trial {trial}, {mode} changed the combat result")
                if trial:
                    writer.writerow([trial, "/".join(order), mode, *key, *metrics])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", help="path to the perf-chain release example")
    parser.add_argument("--repeats", type=int, default=6)
    args = parser.parse_args()
    if args.repeats <= 0 or args.repeats % len(ORDERS):
        parser.error("--repeats must be a positive multiple of six")
    compare(args.binary, args.repeats, csv.writer(sys.stdout, lineterminator="\n"))
