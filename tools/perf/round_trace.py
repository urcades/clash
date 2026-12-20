#!/usr/bin/env python3
"""Inspect one disposable Shellshock volley, including failed trials.

CLASH_TRACE_ROUNDS=1 FIXED_SEATS=1 CLOSE_SEATS=1 CADENCE_MS=90 bash tools/perf/shellshock.sh
python3 tools/perf/round_trace.py /tmp/clash-bench.XXXXXX > rounds.csv

Use the directory printed by shellshock.sh or volley.py. shellshock.sh sets
CLASH_STATS=1. Each volley uses one shooter and unique round IDs. Trigger,
send, send_end, contact and client replies are offsets from the client start.
received_us starts at server session setup and marks a complete decoded frame.
Compare gaps on each clock, never offsets across clocks. A positive early_ms
means time left until the deadline, before the weapon's early allowance.
handler_us includes broadcast work. impact_dispatch_us is the server queue
wait for the later contact message. impact_reply_us ends at enqueue. The
follow-up runs after enqueue and may overlap the next round's wait.
contact_latency_us measures submission to client receipt on one clock.
buffered_* are WebSocket bytes pending,
not network transit times. Missing samples stay blank, including on errors.
"""
import argparse
import csv
import json
from pathlib import Path
import sys

from volley import stats


def difference(current, previous):
    if current is not None and previous is not None:
        return current - previous


def timeline(result, log):
    attempts = result.get("roundTrace")
    if not attempts:
        raise ValueError("no client rounds captured (set CLASH_TRACE_ROUNDS=1)")
    wanted = {(entry["body"], entry["round"]) for entry in attempts}

    def indexed(name):
        by_id = {}
        for event in stats(log, name):
            key = event["body"], event["round"]
            if key not in wanted:
                continue
            if key in by_id:
                raise ValueError(f"ambiguous server event for {key} ({name})")
            by_id[key] = event
        return by_id

    events = indexed("trigger")
    impacts = indexed("shot")
    seen, previous = set(), {}
    for client in attempts:
        body, item = key = client["body"], client["round"]
        if key in seen:
            raise ValueError(f"ambiguous client round for {key}")
        seen.add(key)
        event = events.get(key, {})
        prior = previous.get(body, {})
        row = dict(body=body, round=item)
        for field in ("trigger_us", "send_us", "send_end_us", "buffered_before", "buffered_after",
                      "contact_us", "fired_us", "shot_us", "fire_error_us", "shot_error_us",
                      "fire_error", "shot_error"):
            row[field] = client.get(field)
        for field in ("received_us", "at_ms", "due_ms", "dispatch_us", "handler_us", "accepted"):
            row[field] = event.get(field)
        for name in ("trigger", "send", "send_end", "received"):
            field = name + "_us"
            row[name + "_gap_us"] = difference(row[field], prior.get(field))
        row["at_gap_ms"] = difference(row["at_ms"], prior.get("at_ms"))
        row["send_duration_us"] = difference(row["send_end_us"], row["send_us"])
        row["early_ms"] = difference(row["due_ms"], row["at_ms"]) if row["due_ms"] else None
        row["ack_latency_us"] = difference(row["fired_us"], row["trigger_us"])
        row["confirmation_us"] = difference(row["shot_us"], row["trigger_us"])
        # A trigger can be rejected or the projectile may never reach a
        # target. Match committed contacts directly, even in a partial volley.
        impact = impacts.get(key, {})
        row["contact_latency_us"] = difference(row["shot_us"], row["contact_us"])
        for field in ("dispatch_us", "reply_us", "primary_cpu_us", "primary_runnable_us",
                      "followup_us", "followup_cpu_us", "followup_runnable_us"):
            row["impact_" + field] = impact.get(field)
        previous[body] = row
        yield row


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("directory", type=Path)
    directory = parser.parse_args().directory
    try:
        result = json.loads((directory / "result.json").read_text())
        rows = list(timeline(result, (directory / "server.log").read_text()))
    except (OSError, ValueError, KeyError) as error:
        parser.error(str(error))
    if all(row["accepted"] is None for row in rows):
        print("No matching server triggers. Check CLASH_STATS, CLASH_TRACE_ROUNDS and server version.", file=sys.stderr)
    writer = csv.DictWriter(sys.stdout, fieldnames=list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)


if __name__ == "__main__":
    main()
