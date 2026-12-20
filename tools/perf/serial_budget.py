"""Estimate how much of a volley could meet 50 ms with a dedicated session CPU.

Input is a combined round_trace CSV with layout, build, pair and number.
Hold submission times and measured work fixed. Remove other commands,
I/O and scheduling delays. This is a sensitivity test, not a prediction.
"""

import argparse
from collections import defaultdict
import csv
from pathlib import Path
import sys

from round_budget import LIMIT_US

FIELDS = ("trigger_us", "contact_us", "impact_primary_cpu_us", "impact_followup_cpu_us",
          "confirmation_us")
SCENARIOS = {"cpu_only": (1, 1), "half_primary": (.5, 1), "half_followup": (1, .5),
             "half_both": (.5, .5), "quarter_both": (.25, .25)}


def eligible(volley):
    # A missing contact might still have cost CPU. Never let a later shot
    # benefit from assigning zero work to a hole in the trace.
    if any(n < 1 or n > 12 for n in volley):
        raise ValueError("expected round numbers 1 through 12")
    if len(volley) != 12:
        return None
    if len({row["body"] for row in volley.values()}) != 1:
        raise ValueError("need a single shooter per volley")
    shots = []
    for number in range(1, 13):
        row = volley[number]
        if any(row[k] in (None, "") for k in FIELDS):
            return None
        shot = tuple(int(row[k]) for k in FIELDS)
        trigger, contact, _, _, confirmation = shot
        if min(shot) < 0 or not trigger <= contact <= trigger + confirmation:
            raise ValueError(f"inconsistent trace at round {number}")
        if shots and (trigger < shots[-1][0] or contact < shots[-1][1]):
            raise ValueError("need a trace in contact order")
        shots.append(shot)
    return shots


def latency(shots, primary_scale, followup_scale):
    available = 0
    for trigger, contact, primary, followup, _ in shots:
        reply = max(contact, available) + primary * primary_scale
        yield reply - trigger
        available = reply + followup * followup_scale


def summary(rows):
    groups = defaultdict(lambda: defaultdict(dict))
    for row in rows:
        key = row["layout"], row["build"]
        volley = groups[key][row["pair"]]
        number = int(row["number"])
        if number in volley:
            raise ValueError(f"duplicate round {number} in {key}, pair {row['pair']}")
        volley[number] = row
    for key, group in groups.items():
        included = [shots for volley in group.values() if (shots := eligible(volley))]
        measured = sum(shot[-1] <= LIMIT_US for shots in included for shot in shots)
        counts = [sum(value <= LIMIT_US for shots in included for value in latency(shots, *scales))
                  for scales in SCENARIOS.values()]
        yield (*key, len(group) - len(included), 12 * len(included), measured, *counts)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rounds", type=Path)
    args = parser.parse_args()
    out = csv.writer(sys.stdout, lineterminator="\n")
    out.writerow(("layout", "build", "excluded_volleys", "rounds", "observed", *SCENARIOS))
    with args.rounds.open(newline="") as stream:
        out.writerows(summary(csv.DictReader(stream)))
