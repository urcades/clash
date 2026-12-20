#!/usr/bin/env bash
# Local Linux loopback only. Run at repo root with Node 24 and the Rust toolchain.
set -euo pipefail
unset BOG_DATA_DIR CLASH_NODE CLASH_BOTS CLASH_BOT_HOSTS DUEL_PLACE GRID_WHOLE
export KIND=${KIND:-0} BOTS=${BOTS:-0} PORT=${PORT:-19425} HZ=$(getconf CLK_TCK)
export WINDOW_MS=${WINDOW_MS:-5500} HEIGHT_MM=${HEIGHT_MM:-1050}
# An A/B run can keep the seed binary fixed while alternating server builds.
if [[ -z ${SERVER_BIN:-} || -z ${SEED_BIN:-} ]]; then
    cargo build --locked --release -p duel --bin duel --example perf-seed
fi
release=${CARGO_TARGET_DIR:-target}/release
server_bin=$(realpath "${SERVER_BIN:-$release/duel}")
seed_bin=$(realpath "${SEED_BIN:-$release/examples/perf-seed}")
work=$(mktemp -d /tmp/clash-bench.XXXXXX)
echo "Benchmark files in $work" >&2
export FLOOR_DIR="$work"
server=() client=()
if [[ -n ${SERVER_CPU:-} ]]; then server=(taskset -c "$SERVER_CPU"); fi
if [[ -n ${CLIENT_CPU:-} ]]; then client=(taskset -c "$CLIENT_CPU"); fi
(cd "$work" && "$seed_bin" "$KIND" "$BOTS" >seed.log)
if [[ ${CLASH_SEED_CHECKPOINT:-0} == 1 ]]; then
    grep -Eq '^checkpoint epoch=[0-9]+ tables=1$' "$work/seed.log" || {
        echo "Seed did not confirm a single checkpoint table" >&2
        exit 1
    }
fi
(cd "$work" && exec "${server[@]}" env CLASH_STATS=1 "$server_bin" >server.log 2>&1) &
export SERVER_PID=$!
trap 'kill "$SERVER_PID" 2>/dev/null || true; wait "$SERVER_PID" 2>/dev/null || true' EXIT
for i in {1..150}; do
    if ! kill -0 "$SERVER_PID" 2>/dev/null; then tail "$work/server.log" >&2; exit 1; fi
    if grep -qF "serving on http://127.0.0.1:$PORT" "$work/server.log" &&
        curl -fs --noproxy '*' --max-time 1 "http://127.0.0.1:$PORT/healthz" >/dev/null; then
        timeout 115 "${client[@]}" node tools/perf/shellshock.mjs | tee "$work/result.json"
        grep 'fragments struck' "$work/server.log" >&2 || true
        exit 0
    fi
    sleep .1
done
echo "Server failed to start" >&2
exit 1
