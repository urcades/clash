//! The shared Rust core (docs/superpowers/specs/2026-12-16-rust-core-design.md).
//!
//! The fighter's code written once: the page runs it as WebAssembly
//! (`game/client/core.wasm`, loaded by `game/client/core.js`), so the
//! player, the clone and the deathmatch's bots all run this same code; the
//! server will run it natively for its bots. Slice 1: the place's queries
//! ([`place`]) and the clone's map and ways over it ([`nav`]); slice 2:
//! the walker's feet ([`walk`]); slice 3: posing, the gait's walker and
//! the standing pose ([`motion`], over [`rig`] and [`ik`]).
//!
//! Ported from the page's JavaScript line by line, with its numbers: f64
//! maths, f32 where the page kept a `Float32Array`, and V8's `Math.hypot`
//! ([`js::hypot`]), so the same input gives the same answer.

// (ported line for line: the page's NaN-aware comparisons, its index loops
// and its clamps are kept as they were written)
#![allow(clippy::neg_cmp_op_on_partial_ord, clippy::needless_range_loop, clippy::manual_clamp, clippy::manual_range_contains, clippy::collapsible_if, clippy::too_many_arguments)]

pub mod contact;
pub mod archer;
pub mod attack;
pub mod attack_data;
pub mod blade;
pub mod blade_data;
pub mod brink;
pub mod clear;
pub mod dress;
pub mod feet;
pub mod gear;
pub mod hazard;
pub mod cower;
pub mod flight;
pub mod gunner;
pub mod hold;
pub mod ik;
pub mod js;
pub mod vmath;
pub mod mend;
pub mod mind;
pub mod motion;
pub mod nav;
pub mod pace;
pub mod place;
pub mod rig;
pub mod room;
pub mod senses;
pub mod thrower;
pub mod val;
pub mod walk;
pub mod ward;
pub mod weather_mind;

pub mod ffi;
