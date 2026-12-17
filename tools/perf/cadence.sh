#!/usr/bin/env bash
# From the repo root, run bash tools/perf/cadence.sh [path-to-another-checkout].
# Requires Linux, Bash, stable Rust/Cargo, Node 24, Python 3, curl and timeout.
# REPEATS=2 runs two fresh matches per frequency. Optionally set SERVER_CPU
# and CLIENT_CPU to two available cores for taskset. Uses loopback port 18696.
# Measures first-attempt cycle refusals and successful fire -> fired latency.
# No spin-up, retries, projectile travel, hits, damage or rendering.
set -euo pipefail
lab=$(cd "$(dirname "$0")" && pwd)
cd "${1:-$lab/../..}"
export CLASH=$PWD PORT=18696
unset BOG_DATA_DIR CLASH_NODE CLASH_BOTS CLASH_BOT_HOSTS DUEL_PLACE
target=$(cargo metadata --format-version 1 --no-deps --locked | python3 -c 'import json,sys;print(json.load(sys.stdin)["target_directory"])')
cargo build --release --locked -p duel --lib --bin duel
tmp=$(mktemp -d)
pid=''
stop_server() {
  if [[ -n $pid ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    pid=''
  fi
}
trap 'stop_server; rm -rf -- "$tmp"' EXIT
rustc --edition=2024 -O -L dependency="$target/release/deps" --extern "duel=$target/release/libduel.rlib" "$lab/cadence.rs" -o "$tmp/cadence"
(cd "$tmp" && ./cadence)
server=()
client=()
if [[ -n ${SERVER_CPU:-} ]]; then server=(taskset -c "$SERVER_CPU"); fi
if [[ -n ${CLIENT_CPU:-} ]]; then client=(taskset -c "$CLIENT_CPU"); fi
start_server() {
  local arena
  arena=$(mktemp -d "$tmp/arena.XXXXXX")
  (cd "$arena" && "$tmp/cadence" prepare)
  (cd "$arena" && exec "${server[@]}" "$target/release/duel" >server.log 2>&1) &
  pid=$!
  for _ in {1..150}; do
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    if grep -qF "serving on http://127.0.0.1:$PORT" "$arena/server.log" 2>/dev/null &&
       curl -fs --noproxy '*' --max-time 1 "http://127.0.0.1:$PORT/healthz" >/dev/null; then return; fi
    sleep 0.1
  done
  cat "$arena/server.log" >&2
  exit 1
}
for ((i=0; i<${REPEATS:-2}; i++)); do
  for hz in 60 120; do
    start_server
    "${client[@]}" timeout 25s node "$lab/cadence.mjs" "$hz"
    stop_server
  done
done
