#!/usr/bin/env bash
# Build a local Cargo release control and an opt-in profile-guided release.
# Use a new directory for every experiment. See docs/performance-pgo.md.
set -euo pipefail
if [[ $# != 1 && ! ( $# == 2 && $2 == --train-saves ) ]]; then
  echo "usage: bash tools/perf/pgo.sh NEW_DIRECTORY [--train-saves]" >&2
  exit 2
fi
host=$(rustc -vV | sed -n 's/^host: //p')
profdata="$(rustc --print sysroot)/lib/rustlib/$host/bin/llvm-profdata"
if [[ ! -x "$profdata" ]]; then
  echo "Install llvm-tools-preview for the active Rust toolchain" >&2
  exit 1
fi
mkdir -- "$1"
work=$(realpath -- "$1")
cd "$(dirname "$0")/../.."
rustc -vV | tee "$work/compiler.txt"
mkdir "$work/raw"
unset RUSTFLAGS CARGO_ENCODED_RUSTFLAGS LLVM_PROFILE_FILE CLASH_STATS
unset CLASH_REPLAY_FEEDS CLASH_REPLAY_SCHED CLASH_REPLAY_SESSION
unset CLASH_REPLAY_PUBLISH CLASH_REPLAY_STORE CLASH_REPLAY_CHECKPOINT CLASH_BENCH_PATTERN
args=(build --release --locked --offline --target "$host" -p duel --lib
      --example perf-primary --example perf-fragments --example perf-chain)
# Supplying --target leaves host tools (build scripts and macros) uninstrumented.
CARGO_TARGET_DIR="$work/control" cargo "${args[@]}" --bin duel
export CARGO_TARGET_DIR="$work/target"
out="$work/target/$host/release"
CARGO_ENCODED_RUSTFLAGS="-Cprofile-generate=$work/raw" cargo "${args[@]}"
# Only the fixed cases contribute profiles. Reserve all seed sweeps,
# alternating poses during blasts and WebSocket sessions for evaluation.
(
  export CLASH_REPLAY_SESSION=1
  "$out/examples/perf-primary" 24 >"$work/primary.log"
  "$out/examples/perf-fragments" 8 >"$work/fragments.log"
  "$out/examples/perf-chain" 6 >"$work/chain.log"
  "$out/examples/perf-chain" --nearby 6 >"$work/nearby.log"
  "$out/examples/perf-chain" --crossfire 2 >"$work/crossfire.log"
  if [[ ${2:-} == --train-saves ]]; then
    # Train the checkpoint readers as well as the in-memory hot path. Each
    # invocation numbers its new stores from zero and needs its own parent.
    for storage in wal default; do
      if [[ $storage == default ]]; then export CLASH_REPLAY_CHECKPOINT=default; fi
      for case in chain nearby; do
        flags=()
        if [[ $case == nearby ]]; then flags=(--nearby); fi
        saves="$work/$storage-$case"
        mkdir "$saves"
        CLASH_REPLAY_STORE="$saves" "$out/examples/perf-chain" "${flags[@]}" 4 >"$saves.log"
      done
    done
  fi
)
"$profdata" merge -o "$work/train.profdata" "$work/raw"/*.profraw
"$profdata" show "$work/train.profdata" | tee "$work/profile.txt"
CARGO_ENCODED_RUSTFLAGS="-Cprofile-use=$work/train.profdata" cargo "${args[@]}" --bin duel
printf 'Control %s\nPGO %s\n' "$work/control/$host/release" "$out"
