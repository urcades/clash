//! The page's modules (game/client/*.js), ported as the bots' host needs
//! them: each a file of the same name, line for line with the JavaScript;
//! `world` is main.js's own state and handlers.
pub mod clone;
pub mod movement;
pub mod npc;
pub mod place;
pub mod wind;
pub mod world;

pub use world::World;
