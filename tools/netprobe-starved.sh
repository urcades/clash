#!/bin/bash
# A fresh server held to a share of one core, and the probe against it
# (tools/netprobe.mjs): what a player gets on a box that is too small.
#
#   tools/netprobe-starved.sh [share of a core, per cent: 25] [seconds: 60] [guns|melee]
#
# Linux, as root, cgroup v1's cpu controller (the cloud sessions have it).
# The data goes to a new folder under $TMPDIR; the server is the release
# build (cargo build --release -p duel). Note what this does and does not
# show: a quota stops every thread for the rest of each 100 ms once it is
# spent, so the worst gaps here are the quota's own; the sums (how many
# poses a second arrive, how long a shot waited) are what to compare.
set -e
share=${1:-25}; secs=${2:-60}; mode=${3:-guns}
root=$(cd "$(dirname "$0")/.." && pwd)
dir=$(mktemp -d); port=$((8200 + RANDOM % 500)); cg=/sys/fs/cgroup/cpu/netprobe-$$
mkdir -p "$cg"; echo 100000 > "$cg/cpu.cfs_period_us"; echo $((share * 1000)) > "$cg/cpu.cfs_quota_us"
PORT=$port BOG_DATA_DIR=$dir CLASH_STATS=1 "$root/target/release/duel" > "$dir/server.log" 2>&1 &
pid=$!
trap 'kill $pid 2>/dev/null; sleep 1; rmdir "$cg" 2>/dev/null' EXIT
sleep 2; echo $pid > "$cg/cgroup.procs"
node "$root/tools/netprobe.mjs" $port "$mode" "$secs"
echo; echo "== the server's own lines =="
grep -E "^shots:|^stats: relay" "$dir/server.log" | sed -E 's/ · warmth.*//' | tail -8; grep "^lines:" "$dir/server.log" | tail -2 | tr "·" "\n"
