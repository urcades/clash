#!/usr/bin/env python3
"""Locate the 50 ms misses by trigger position in pooled volley traces.

Read one or more CSVs from round_trace.py, or a combined file containing
a one-based number per volley (as in docs/performance-store-rounds.csv).
Use a separate file for each volley when there is no number column.
Missing replies remain in the denominator. Only compute medians for
confirmed shots. A dispatch wait can overlap the previous follow-up.
"""

import argparse
import csv
from pathlib import Path
from statistics import median
import sys

LIMIT_US = 50_000


def positions(paths):
    for path in paths:
        with path.open(newline="") as stream:
            for i, row in enumerate(csv.DictReader(stream), 1):
                number = int(row.get("number", i))
                if number < 1 or number > 12:
                    raise ValueError(f"{path} has an unexpected trigger position {number}")
                yield number, row


def summary(rows):
    groups = [[], [], [], [], []]
    for number, row in rows:
        groups[min(number, 5) - 1].append(row)
    for key, group in zip(("1", "2", "3", "4", "5-12"), groups, strict=True):
        if not group:
            continue
        replies = [r for r in group if r["confirmation_us"]]
        late = [r for r in replies if int(r["confirmation_us"]) > LIMIT_US]

        def ms(field):
            samples = [int(r[field]) for r in replies if r[field]]
            return round(median(samples) / 1000, 2) if samples else ""

        queued = sum(int(r["impact_dispatch_us"]) > LIMIT_US
                     for r in late if r["impact_dispatch_us"])
        # Sum durations, never timestamps from the two different clocks.
        slow = sum(int(r["contact_us"]) - int(r["trigger_us"]) + int(r["impact_reply_us"]) > LIMIT_US
                   for r in late if r["contact_us"] and r["trigger_us"] and r["impact_reply_us"])
        yield (key, len(group), len(replies), len(replies) - len(late),
               ms("confirmation_us"), ms("impact_dispatch_us"), ms("impact_reply_us"), queued, slow)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("traces", nargs="+", type=Path)
    args = parser.parse_args()
    out = csv.writer(sys.stdout, lineterminator="\n")
    out.writerow(("position", "attempts", "confirmed", "within_50ms", "confirmation_ms",
                  "dispatch_ms", "handler_ms", "late_dispatch_over_50ms",
                  "late_submission_plus_handler_over_50ms"))
    out.writerows(summary(positions(args.traces)))
