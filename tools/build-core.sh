#!/bin/sh
# The shared Rust core (crates/core) built for the page: game/client/core.wasm,
# which the server embeds (game/src/page.rs) and the tools and tests load.
# Run it after any change under crates/core; commit the .wasm with it (the
# server's build stops when the .wasm is older than the core's source:
# game/build.rs). Needs: rustup target add wasm32-unknown-unknown
set -e
cd "$(dirname "$0")/.."
cargo build --release -p clash-core --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/clash_core.wasm game/client/core.wasm
# the source it was built from, for game/build.rs to check
cat crates/core/Cargo.toml crates/core/src/*.rs | cksum | cut -d' ' -f1 > game/client/core.wasm.sum
ls -l game/client/core.wasm
