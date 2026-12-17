//! The page's modules (game/client/*.js), ported as the bots' host needs
//! them: each a file of the same name, line for line with the JavaScript;
//! `world` is main.js's own state and handlers.
pub mod clone;
pub mod cut;
pub mod dm;
pub mod guard;
pub mod gun;
pub mod hazard;
pub mod jsx;
pub mod live;
pub mod knobs;
pub mod movement;
pub mod npc;
pub mod minds;
pub mod place;
pub mod rack;
pub mod rig;
pub mod target;
pub mod think;
pub mod arms;
pub mod blows;
pub mod clash;
pub mod strike;
pub mod fly;
pub mod down;
pub mod gear;
pub mod pain;
pub mod pose;
pub mod posture;
pub mod swing;
pub mod ragdoll;
pub mod weather;
pub mod view;
pub mod weapons;
pub mod wind;
pub mod world;

pub use world::World;
