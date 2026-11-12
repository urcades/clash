//! Rust port of the paperdoll kernel (`paper-doll/v3`): types, the eight laws
//! and the seven editing operations. Dependency-free.

mod body;
mod json;
mod ops;
mod validate;

pub use body::{
    AcceptToken, Body, Connection, Element, Endpoint, PROTOCOL, ProtocolError, Side, Vessel,
    VesselId, is_accepted, is_id, matches,
};
pub use json::{Json, document_to_json};
pub use ops::{
    InsertVessel, connect, delete_vessel, disconnect, insert_element, insert_vessel, move_element,
    remove_element,
};
pub use validate::{Layout, derive_layout, validate};
