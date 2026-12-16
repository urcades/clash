//! The shared Rust core (docs/superpowers/specs/2026-12-16-rust-core-design.md).
//!
//! The fighter's code written once: the page runs it as WebAssembly
//! (`game/client/core.wasm`, loaded by `game/client/core.js`), so the
//! player, the clone and the deathmatch's bots all run this same code; the
//! server will run it natively for its bots. Slice 1: the place's queries
//! ([`place`]) and the clone's map and ways over it ([`nav`]); slice 2:
//! the walker's feet ([`walk`]).
//!
//! Ported from the page's JavaScript line by line, with its numbers: f64
//! maths, f32 where the page kept a `Float32Array`, and V8's `Math.hypot`
//! ([`js::hypot`]), so the same input gives the same answer.

pub mod js;
pub mod nav;
pub mod place;
pub mod walk;

#[cfg(target_arch = "wasm32")]
mod ffi;
