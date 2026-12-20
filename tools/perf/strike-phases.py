#!/usr/bin/env python3
"""Collect disjoint strike intervals in fixed checkpoint and WAL replays (Linux)."""

import argparse
import csv
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

import checkpoint

PHASES = ("Gear", "Cells", "Parts", "Split", "Follow", "Wounds", "Kept", "Signal", "Bones",
          "Tissue", "Release", "Extras", "Pain", "Debris", "Vitals", "Ledger", "Harm", "Finish")
HEADLINE = ("begin", "setup", "armour", "contact", "damage", "tail")
KINDS = ("impact", "fragments", "pressure")


def stages(lines):
    """Count committed strikes once, ignoring slow-strike and inclusive reports."""
    totals = {kind: dict.fromkeys(("n", *HEADLINE, *PHASES), 0) for kind in KINDS}
    for line in lines:
        if not line.startswith("stats: "):
            continue
        kind = line.split(" ", 2)[1]
        if kind not in totals:
            continue
        values = {key: int(n) for key, n in re.findall(r"\b(\w+)=(\d+)", line)}
        if totals[kind].keys() - values.keys():
            raise ValueError(f"missing committed strike metrics in {line}")
        # Each printed interval truncates to whole microseconds.
        remainder = values["damage"] - sum(values[k] for k in PHASES)
        if not 0 <= remainder < len(PHASES):
            raise ValueError(f"damage intervals do not close in {line}")
        for key in totals[kind]:
            totals[kind][key] += values[key]
    return totals


def sample(binary, case, mode):
    with tempfile.TemporaryDirectory() as root:
        env = dict(os.environ, CLASH_STATS="1", CLASH_REPLAY_SESSION="1",
                   CLASH_REPLAY_SCHED="1", CLASH_REPLAY_STORE=root)
        env.pop("CLASH_REPLAY_CHECKPOINT", None)
        if mode == "default":
            env["CLASH_REPLAY_CHECKPOINT"] = mode
        flags = [] if case == "chain" else ["--" + case]
        output = subprocess.check_output([binary, *flags], env=env, encoding="utf-8")
    lines = output.splitlines()
    key, blows, metrics = checkpoint.parse(lines, case, mode)
    costs = stages(lines)
    if costs["impact"]["n"] != 1 or sum(c["n"] for c in costs.values()) != int(key[1]):
        raise ValueError(f"missing or duplicate committed strikes for {case}")
    return (key, blows), metrics[:3], costs


def compare(binary, case, pairs, writer):
    writer.writerow(["trial", "store", "case", "hits", "order", "state",
                     "replay_us", "cpu_us", "runnable_us", "kind", "n",
                     *(f"{name}_us" for name in (*HEADLINE, *PHASES))])
    reference = None
    for trial in range(pairs + 1):
        for mode in (("wal", "default") if trial % 2 else ("default", "wal")):
            result, elapsed, costs = sample(binary, case, mode)
            if reference is None:
                reference = result
            if result != reference:
                raise ValueError(f"changed replay in {case} trial {trial}, {mode}")
            if trial:
                for kind in KINDS:
                    writer.writerow([trial, mode, *result[0], *elapsed, kind, *costs[kind].values()])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("--case", choices=checkpoint.HITS, default="nearby")
    parser.add_argument("--pairs", type=int, default=10)
    args = parser.parse_args()
    if args.pairs < 1:
        parser.error("expected a positive number of pairs")
    compare(args.binary.resolve(), args.case, args.pairs, csv.writer(sys.stdout, lineterminator="\n"))
