//! rack.js, as far as the bots read it. TODO(6e): the places' layout
//! (anchors, WALL_Z) and Rack.shown for the melee mode; Shellshock's rack
//! stays empty.

/// A filled place within REACH (facing it) or an item within ITEM_REACH can be taken.
pub const REACH: f64 = 1.6;
pub const ITEM_REACH: f64 = 1.2;
