#!/usr/bin/env python3
"""Extract per-grenade costs from CLASH_STATS=1 perf-chain logs, including repeats.

Use the three exclusive phases for sums. Inclusive time also counts descendants.
The server emits children before their parent. Only use serial replay output.
"""

import csv
import re
import sys
from collections import Counter

from volley import stats

PHASES = ("break", "fragments", "pressure")


def verify(events, name):
    """All durations are truncated to microseconds after subtracting child spans."""
    if not events:
        raise ValueError(f"{name} has no detonations, set CLASH_STATS=1")
    seen = set()
    children = Counter()
    for e in events:
        if e["item"] in seen or e["parent"] in seen or e["item"] == e["parent"]:
            raise ValueError(f"{name} invalid detonation order")
        seen.add(e["item"])
        children[e["parent"]] += 1
    if set(children) - seen - {0}:
        raise ValueError(f"{name} missing parent")
    for suffix in ("_us", "_cpu_us"):
        fields = [phase + suffix for phase in PHASES]
        # Linux CPU counters can be unavailable. Never infer zero from a gap.
        if suffix == "_cpu_us" and any(
            k not in e for e in events for k in [*fields, "inclusive" + suffix]
        ):
            continue
        nested = Counter()
        for e in events:
            total = e["inclusive" + suffix]
            own = sum(e[k] for k in fields)
            error = total - own - nested[e["item"]]
            if not 0 <= error <= len(fields) - 1 + children[e["item"]]:
                raise ValueError(f"{name} inconsistent {suffix} timing for item {e['item']}")
            nested[e["parent"]] += total


def extract(lines):
    events = []
    counts = Counter()
    for line in lines:
        if line.startswith("stats: detonation "):
            events.extend(stats(line, "detonation"))
        elif match := re.match(r"case=(\w+) ", line):
            name = match[1]
            counts[name] += 1
            verify(events, name)
            for e in events:
                yield dict(case=name, replay=counts[name], **e)
            events.clear()
    if events or not counts:
        raise ValueError("expected complete perf-chain replays, no sweep or partial logs")


if __name__ == "__main__":
    columns = ["case", "replay", "item", "parent"]
    for phase in (*PHASES, "inclusive"):
        columns.extend((phase + "_us", phase + "_cpu_us"))
    writer = csv.DictWriter(sys.stdout, fieldnames=columns, lineterminator="\n")
    writer.writeheader()
    writer.writerows(extract(sys.stdin))
