#!/usr/bin/env python3
"""Summarize volley.py logs. Keep controls, workloads and CPU affinities separate."""

import argparse
import csv
import math
import sys
from collections import defaultdict
from statistics import median


def workload(row):
    """Classify by both the timed fragment count and the completed burst log."""
    if row["valid"] != "1":
        return "invalid"
    if row.get("nearby") == "1":
        bursts = row["first_bursts"].split()
        if len(bursts) == 4 and str(sum(map(int, bursts))) == row["fragments"] == row["completed_burst_hits"]:
            return "four"
    if row["fragments"] == row["completed_burst_hits"] == "120" and row["first_bursts"] == "60 60":
        return "double"
    if row["fragments"] == row["completed_burst_hits"] == "60" and row["first_bursts"] == "60":
        return "single"
    if row["fragments"] == row["completed_burst_hits"] == "0":
        return "none"
    return "other"


def metrics(rows):
    def middle(key):
        samples = [float(r[key]) for r in rows if r.get(key)]
        return round(median(samples) / (1000 if key.endswith("_us") else 1), 1) if samples else "-"

    def p95(samples):
        return round(samples[math.ceil(.95 * len(samples)) - 1], 1) if samples else "-"

    # An accepted trigger is distinct from a confirmed hit. Older captures
    # contain client acknowledgments without a matching server breakdown.
    acks = sorted(float(r[f"fired_{i}_ms"]) for r in rows for i in range(1, 13))
    handlers = [int(v) for r in rows for i in range(1, 13)
                if (v := r.get(f"fire{i}_reply_us"))]
    contacts = sorted(float(r[f"shot_{i}_ms"]) for r in rows for i in range(1, 13))
    confirmations = sorted(float(r[f"confirmation_{i}_ms"]) for r in rows for i in range(1, 13))
    return [len(rows), middle("shot_1_ms"), middle("first_change_ms"),
            middle("shot_2_ms"), middle("confirmation_2_ms"), middle("shot1_followup_us"),
            middle("shot2_dispatch_us"), middle("shot2_reply_us"),
            p95(contacts),
            sum(t <= 50 for t in contacts), len(contacts),
            sum(float(r["shot_2_ms"]) <= 50 for r in rows),
            middle("shot1_followup_cpu_us"), middle("shot1_followup_runnable_us"),
            middle("tail_us"), middle("fired_2_ms"), middle("bot_cpu_ms"),
            middle("confirmation_1_ms"), sum(float(r["confirmation_2_ms"]) <= 50 for r in rows),
            middle("server_cpu_ms"), middle("runnable_ms"),
            p95(confirmations), sum(t <= 50 for t in confirmations),
            middle("initialFloorBytes"), middle("initialArrows"), middle("floorBytes"),
            middle("shot1_primary_cpu_us"), middle("shot1_primary_runnable_us"),
            middle("bot_nice"), middle("bot_pose_gaps"), middle("bot_pose_gap_p95_ms"),
            middle("bot_pose_gap_max_ms"), p95(acks), sum(t <= 50 for t in acks),
            round(median(handlers)) if handlers else "-", middle("trigger_gap_p50_ms"),
            sum(float(r["confirmation_1_ms"]) <= 50 for r in rows),
            middle("shot1_pieces"), middle("shot1_reused"), middle("shot1_place_us")]


BUDGET_COLUMNS = ["budget_samples", "budget_ms", "serial_cpu_ms", "over_budget",
                  "serial_cpu_minus_budget_ms", "min_cut_pct"]


def second_shot_budget(rows):
    """Optimistic CPU budget from shot one's submission to shot two's deadline.

    Count only the two primary handlers and the first shot's follow-up.
    Even with zero runnable wait, queue overhead and transit, any excess
    must come off this serial path. Compute differences per volley before
    taking medians. Older logs can omit counters.
    """
    cpu_keys = ("shot1_primary_cpu_us", "shot1_followup_cpu_us", "shot2_primary_cpu_us")
    needed = (*cpu_keys, "second_trigger_gap_ms", "confirmation_1_ms", "shot_1_ms")
    samples = []
    for row in rows:
        if not all(row.get(k) for k in needed):
            continue
        flight = float(row["confirmation_1_ms"]) - float(row["shot_1_ms"])
        budget = float(row["second_trigger_gap_ms"]) + 50 - flight
        cpu = sum(float(row[k]) for k in cpu_keys) / 1000
        if cpu > 0 and budget > 0:
            samples.append((budget, cpu, cpu - budget, 100 * max(0, cpu - budget) / cpu))
    if not samples:
        return [0, "-", "-", "-", "-", "-"]
    budget, cpu, excess, cut = zip(*samples)
    return [len(samples), round(median(budget), 1), round(median(cpu), 1),
            sum(x > 0 for x in excess), round(median(excess), 1), round(median(cut), 1)]


def matching_openings(rows, builds):
    """Select complete groups with identical ordered opening blow logs and grenade patterns."""
    pairs = defaultdict(dict)
    for r in rows:
        pair = pairs[r["pair"]]
        if r["build"] in pair:
            raise ValueError(f"duplicate opening in pair {r['pair']}")
        pair[r["build"]] = (r["pattern"], r["pattern_items"], r["opening_blow_count"],
                            r["opening_blow_hash"], r["first_bursts"])
    return {n for n, group in pairs.items() if group.keys() == set(builds)
            and len(set(group.values())) == 1 and group[builds[0]][3]}


def summarize(file, paired, compare_affinity=False, budget=False, builds=("before", "after"),
              same_opening=False):
    groups = defaultdict(list)
    affinities = {}
    seen = set()
    reader = csv.DictReader(file)
    if same_opening:
        required = {"pattern", "pattern_items", "opening_blow_count", "opening_blow_hash"}
        if not required.issubset(reader.fieldnames or ()):
            raise ValueError("matching opening logs requires --pattern-start data")
    layout = [k for k in ("nearby", "seed_checkpoint") if k in (reader.fieldnames or [])]
    if len(builds) < 2 or len(set(builds)) != len(builds):
        raise ValueError("select at least two distinct build labels")
    if compare_affinity and len(builds) != 2:
        raise ValueError("an affinity comparison requires exactly two builds")
    available = set()
    for row in reader:
        available.add(row["build"])
        if row["build"] not in builds:
            continue
        key = tuple(row[k] for k in ("server_cpus", "humans", "bots", "height", "warmup_ms"))
        key += (row.get("range_mm", "102529"), row.get("cadence_ms", "0"))
        key += tuple(row[k] or "0" for k in layout)
        if compare_affinity:
            # One experiment, two CPU lists. Keep the actual CPU list on
            # each output row and reject ambiguous pair IDs from other runs.
            build = row["build"]
            if affinities.setdefault(build, key[0]) != key[0]:
                raise ValueError(f"multiple CPU lists for {build}")
            key = ("", *key[1:])
            identity = (key, build, row["pair"])
            if identity in seen:
                raise ValueError(f"duplicate affinity trial {identity}")
            seen.add(identity)
        groups[key].append(row)
    if available and not groups:
        raise ValueError(f"no matching builds, available labels are {sorted(available)}")
    if compare_affinity and (set(affinities) != set(builds) or len(set(affinities.values())) != 2):
        raise ValueError("expected two different CPU lists, one per build")
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["server_cpus", "humans", "bots", "height", "warmup_ms", "range_mm", "cadence_ms", *layout, "build",
                     "attempts", "valid", "workload", "used", "contact1_ms", "change_ms",
                     "contact2_ms", "confirmation2_ms", "followup1_ms", "dispatch2_ms",
                     "reply2_ms", "pooled_contact_p95_ms", "within_50ms", "contacts",
                     "contact2_within_50ms", "followup1_cpu_ms", "followup1_runnable_ms",
                     "fragment_tails_ms", "fire_ack2_ms", "bot_cpu_ms", "confirmation1_ms",
                     "confirmation2_within_50ms", "server_cpu_ms", "runnable_ms",
                     "pooled_confirmation_p95_ms", "confirmations_within_50ms",
                     "initial_floor_bytes", "initial_arrows", "floor_bytes",
                     "primary1_cpu_ms", "primary1_runnable_ms", "bot_nice", "bot_pose_gaps",
                     "bot_pose_gap_p95_ms", "bot_pose_gap_max_ms", "pooled_fire_ack_p95_ms",
                     "fire_acks_within_50ms", "pooled_fire_handler_median_us", "trigger_gap_p50_ms",
                     "confirmation1_within_50ms", "armour1_pieces", "armour1_reused", "armour1_place_ms",
                     *(BUDGET_COLUMNS if budget else [])])
    for key, trials in sorted(groups.items()):
        for label in ["all", "four", "double", "single", "none", "other"]:
            selected = [r for r in trials if workload(r) != "invalid" and
                        (label == "all" or workload(r) == label)]
            if same_opening:
                common = matching_openings(selected, builds)
                selected = [r for r in selected if r["pair"] in common]
            elif paired:
                common = set.intersection(*(
                    {r["pair"] for r in selected if r["build"] == b} for b in builds
                ))
                selected = [r for r in selected if r["pair"] in common]
            if not selected and label != "all":
                continue
            for build in builds:
                attempted = [r for r in trials if r["build"] == build]
                valid = sum(workload(r) != "invalid" for r in attempted)
                used = [r for r in selected if r["build"] == build]
                writer.writerow([affinities.get(build, key[0]), *key[1:], build,
                                 len(attempted), valid, label, *metrics(used),
                                 *(second_shot_budget(used) if budget else [])])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=argparse.FileType("r"))
    parser.add_argument("--paired", action="store_true",
                        help="only include trials where all selected builds qualify for that row")
    parser.add_argument("--same-opening", action="store_true",
                        help="require all builds and equal controlled patterns and opening blow logs")
    parser.add_argument("--compare-affinity", action="store_true",
                        help="match pairs across CPU lists in one --after-server-cpu experiment")
    parser.add_argument("--budget", action="store_true",
                        help="append optimistic CPU budget for a 50 ms second confirmation")
    parser.add_argument("--builds", nargs="+", default=("before", "after"),
                        help="build labels in the desired order (default: before after)")
    args = parser.parse_args()
    summarize(args.file, args.paired, args.compare_affinity, args.budget, args.builds, args.same_opening)
