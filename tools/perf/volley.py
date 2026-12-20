#!/usr/bin/env python3
"""Alternate two release servers with one fixed-seat Yard seed. Run from the repo root.

Each --case is humans,bots,starting aim in mm. Example with Linux CPU pinning:
SERVER_CPU=0 CLIENT_CPU=3 python3 tools/perf/volley.py OLD NEW SEED --case 2,3,1050
Use separate PORT values for concurrent invocations. Keep failed trials in the output.

For reproducible hand grenade directions, apply tools/perf/fragment-pattern.patch
to disposable copies of both servers before building them. Pass --pattern-start
1000001 to use the first perf-chain pattern in pair 1 and increment per pair.
Only the direction seed is controlled. Compare opening_blow_hash on both sides
to check for differences in logged combat, including concurrent bot activity.
"""
import argparse
from collections import Counter
import csv
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys


def stats(log, name):
    for line in log.splitlines():
        if line.startswith(f"stats: {name} "):
            yield {k: int(v) for k, v in re.findall(r"([a-z_]+)=(\d+)", line)}


def add_server_timings(row, log, shots, valid):
    # Ordered shot replies identify rounds only for a complete volley.
    # Join triggers by round ID in case another player's input intervened.
    fires = {e["round"]: e for e in stats(log, "fire") if e["body"] == 1}
    projections = {e["round"]: e for e in stats(log, "projection")}
    for i in range(12):
        shot = shots[i] if valid else {}
        fire = fires.get(shot.get("round"), {})
        projection = projections.get(shot.get("round"), {})
        for key in ("pieces", "reused", "place_us"):
            row[f"shot{i+1}_{key}"] = projection.get(key, "")
        for key in ("dispatch_us", "reply_us", "followup_us", "followup_cpu_us", "followup_runnable_us",
                    "primary_cpu_us", "primary_runnable_us"):
            row[f"shot{i+1}_{key}"] = shot.get(key, "")
        for key in ("dispatch_us", "reply_us"):
            row[f"fire{i+1}_{key}"] = fire.get(key, "")


def pattern_fields(log, pattern):
    # The marker is present even when the aim misses all belt grenades.
    if list(stats(log, "pattern")) != [{"value": pattern}]:
        raise ValueError("expected the requested pattern from a fragment-pattern.patch server")
    items = []
    for event in stats(log, "pattern_item"):
        if "item" not in event or event.get("seed") != event["item"] ^ pattern:
            raise ValueError("incorrect grenade direction seed")
        items.append(event["item"])
    # Inner bursts finish before the burst that triggered them.
    bursts = re.findall(r"^grenade: (\d+) burst at ", log, re.M)
    if Counter(items) != Counter(map(int, bursts)):
        raise ValueError("grenade pattern and completed burst logs disagree")
    opening, end, _ = log.partition("stats: shot body=1 ")
    blows = [s for s in opening.splitlines() if s.startswith("blow: ")]
    digest = hashlib.blake2b("\n".join(blows).encode(), digest_size=16).hexdigest() if end and blows else ""
    return dict(pattern=pattern, pattern_items=" ".join(map(str, items)),
                opening_blow_count=len(blows) if end else "", opening_blow_hash=digest)


def run(build, pair, binary, seed, scenario, close, cadence, nice, after_cpus=None, nearby=False,
        pattern=None):
    humans, bots, height = map(int, scenario.split(","))
    env = dict(os.environ, SERVER_BIN=str(binary.resolve()), SEED_BIN=str(seed.resolve()),
               FIXED_SEATS="1", HUMANS=str(humans), BOTS=str(bots), HEIGHT_MM=str(height),
               KIND="0", WINDOW_MS="6500" if bots else "5500", QUIET="0",
               CLOSE_SEATS=str(int(close)), NEARBY_SEAT=str(int(nearby)), CADENCE_MS=str(cadence))
    env.pop("BOT_NICE", None)
    env.pop("CLASH_BENCH_PATTERN", None)
    if pattern is not None:
        env["CLASH_BENCH_PATTERN"] = str(pattern)
    if after_cpus and build == "after":
        env["SERVER_CPU"] = after_cpus
    if nice is not None:
        env["BOT_NICE"] = str(nice if build == "after" else 0)
    trial = subprocess.run(["bash", "tools/perf/shellshock.sh"], env=env,
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    match = re.search(r"^Benchmark files in (.+)$", trial.stderr, re.M)
    if not match or not (Path(match[1]) / "server.log").is_file():
        raise RuntimeError(trial.stderr)
    work = Path(match[1])
    print(build, pair, scenario, work, file=sys.stderr, flush=True)
    log = (work / "server.log").read_text()
    result = json.loads(trial.stdout) if trial.stdout.strip() else {}
    fragments = list(stats(log, "fragments"))
    hits = sum(f["n"] for f in fragments)
    completed = sum(map(int, re.findall(r"(\d+) fragments struck in ", log)))
    errors = list(result.get("errors", []))
    if trial.returncode and not errors:
        errors.append(next((s for s in trial.stderr.splitlines() if "AssertionError" in s),
                           f"launcher exit {trial.returncode}"))
    if "panicked at" in log:
        errors.append("server panic")
    extra = {}
    if pattern is not None:
        try:
            extra = pattern_fields(log, pattern)
        except ValueError as error:
            errors.append(str(error))
            extra = dict(pattern=pattern, pattern_items="", opening_blow_count="", opening_blow_hash="")
    expected = ([[1, 60281, 3000, 40278, 393], [2, 71106, 3000, 14144, 1963]] if close else
                [[1, -14144, 3000, 71106, -196], [2, 71106, 3000, 14144, 1374]])
    if nearby:
        expected.append([3, 73200, 3000, 14550, 1571])
    if result and result["startPoses"][:len(expected)] != expected:
        errors.append("different starting positions")
    # Reject incomplete volleys before using response order to identify rounds.
    shots = [s for s in stats(log, "shot") if s["body"] == 1]
    valid = (not errors and len(shots) == 12 and result.get("changed", 0) > 0 and
             all(len(result.get(k, [])) == 12 for k in ("fired", "shot", "confirmation")))
    if not valid and not errors:
        errors.append("incomplete volley or server trace")
    blows = log.split("blow: first -> second | rifle-round shot")
    row = dict(humans=humans, bots=bots, height=height, pair=pair, build=build,
               server_cpus=env.get("SERVER_CPU", "all"), warmup_ms=env.get("WARMUP_MS", "3800"),
               valid=int(valid), errors=" | ".join(errors).replace("\n", " "),
               fragments=hits, completed_burst_hits=completed, rifle_blows=len(blows) - 1,
               first_bursts=" ".join(re.findall(r"(\d+) fragments struck in ", blows[1])) if len(blows) >= 3 else "",
               ack_count=len(result.get("fired", [])), shot_count=len(result.get("shot", [])),
               trigger_gap_p50_ms=result.get("triggerGapMs", {}).get("p50", ""),
               trigger_gap_max_ms=result.get("triggerGapMs", {}).get("max", ""),
               second_trigger_gap_ms=round(result["secondTriggerGapMs"], 3) if "secondTriggerGapMs" in result else "",
               cgroup_throttled=result.get("throttleCount", ""),
               bot_nice=env.get("BOT_NICE", ""), bot_bodies=result.get("botBodies", ""),
               bot_pose_gaps=result.get("botPoseGapMs", {}).get("n", ""),
               bot_pose_gap_p95_ms=result.get("botPoseGapMs", {}).get("p95", ""),
               bot_pose_gap_max_ms=result.get("botPoseGapMs", {}).get("max", ""),
               pose_gap_p95_ms=result.get("poseGapMs", {}).get("p95", ""),
               first_change_ms=round(result["firstChangeMs"], 3) if "firstChangeMs" in result else "",
               bot_cpu_ms=round(sum(result["botMs"]), 2) if result else "",
               range_mm=28287 if close else 102529, cadence_ms=cadence,
               server_cpu_ms=round(result["cpuPct"] * result["wallMs"] / 100) if result else "",
               runnable_ms=round(result["runQueue"]["totalMs"], 2) if result else "")
    for key in ("initialFloorBytes", "initialArrows", "floorBytes", "floorCount", "ammoBytes", "ammoCount"):
        row[key] = result.get(key, "")
    for key in ("setup", "contact", "damage", "tail", "armour"):
        row[f"{key}_us"] = sum(f[key] for f in fragments)
    add_server_timings(row, log, shots, valid)
    for key in ("fired", "shot", "confirmation"):
        for i in range(12):
            samples = result.get(key, [])
            row[f"{key}_{i+1}_ms"] = round(samples[i], 3) if i < len(samples) else ""
    if env.get("CLASH_SEED_CHECKPOINT") == "1":
        row["seed_checkpoint"] = 1
    if nearby:
        row["nearby"] = 1
        # Both other clients are stationary and never attack. Use the end
        # of the opening handler even if the next shot misses every cell.
        opening = log.partition("stats: shot body=1 ")[0]
        row["first_bursts"] = " ".join(re.findall(r"(\d+) fragments struck in ", opening))
    row.update(extra)
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("before", "after", "seed"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--case", action="append")
    parser.add_argument("--close", action="store_true",
                        help="use adjacent Yard spawns, 28.3 m apart instead of 102.5 m")
    parser.add_argument("--nearby", action="store_true",
                        help="close seats plus a third stationary rifleman 2.13 m from the target")
    parser.add_argument("--pairs", type=int, default=4)
    parser.add_argument("--pattern-start", type=int, metavar="N",
                        help="set grenade direction pattern to N + pair - 1 in both patched servers")
    parser.add_argument("--cadence-ms", type=int, default=0,
                        help="trigger interval in ms, allowing overlapping flights (0 keeps serial flight)")
    parser.add_argument("--after-bot-nice", type=int, choices=range(1, 20),
                        help="Linux scheduling experiment, bot workers nice 0 before, N after")
    parser.add_argument("--after-server-cpu", metavar="LIST",
                        help="override SERVER_CPU for the second build, e.g. 0,4 to compare CPU placement")
    args = parser.parse_args()
    if args.pattern_start is not None and not (args.pairs > 0 and 0 <= args.pattern_start <= 2**64 - args.pairs):
        parser.error("--pattern-start requires positive pairs and every pattern to fit in u64")
    if args.nearby:
        args.close = True
        args.case = args.case or ["3,0,1040"]
        if any(case.split(",")[:2] != ["3", "0"] for case in args.case):
            parser.error("--nearby requires three clients and no bots")
    if args.after_bot_nice and any(int(case.split(",")[1]) == 0 for case in args.case or []):
        parser.error("the bot scheduling probe needs bots")
    if args.cadence_ms and args.cadence_ms < 83:
        parser.error("the rifle requires at least 83 ms between triggers")
    for path in (args.before, args.after, args.seed):
        if not path.is_file() or not os.access(path, os.X_OK):
            parser.error(f"expected an executable at {path}")
    writer = None
    builds = [("before", args.before), ("after", args.after)]
    for pair in range(1, args.pairs + 1):
        pattern = args.pattern_start + pair - 1 if args.pattern_start is not None else None
        for case in args.case or ["2,3,1050"]:
            for name, server in builds:
                row = run(name, pair, server, args.seed, case, args.close, args.cadence_ms,
                          args.after_bot_nice, args.after_server_cpu, args.nearby, pattern)
                if writer is None:
                    writer = csv.DictWriter(sys.stdout, fieldnames=list(row), lineterminator="\n")
                    writer.writeheader()
                writer.writerow(row)
                sys.stdout.flush()
        builds.reverse()


if __name__ == "__main__":
    main()
