use std::collections::BTreeMap;

use crate::json::Json;

pub const PROTOCOL: &str = "paper-doll/v3";

pub type VesselId = String;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Side {
    Top,
    Right,
    Bottom,
    Left,
}

impl Side {
    pub const ALL: [Side; 4] = [Side::Top, Side::Right, Side::Bottom, Side::Left];

    pub fn opposite(self) -> Side {
        match self {
            Side::Top => Side::Bottom,
            Side::Right => Side::Left,
            Side::Bottom => Side::Top,
            Side::Left => Side::Right,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Side::Top => "top",
            Side::Right => "right",
            Side::Bottom => "bottom",
            Side::Left => "left",
        }
    }

    /// Grid step for this side: top is y-1, bottom y+1, left x-1, right x+1.
    pub(crate) fn vector(self) -> (i32, i32) {
        match self {
            Side::Top => (0, -1),
            Side::Right => (1, 0),
            Side::Bottom => (0, 1),
            Side::Left => (-1, 0),
        }
    }
}

/// `^[a-z][a-z0-9-]*$`
pub fn is_id(s: &str) -> bool {
    let mut bytes = s.bytes();
    matches!(bytes.next(), Some(b'a'..=b'z'))
        && bytes.all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'-'))
}

#[derive(Clone, Debug, PartialEq)]
pub struct AcceptToken {
    pub kind: String,
    pub ty: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Element {
    pub kind: String,
    pub ty: Option<String>,
    pub id: Option<String>,
    pub data: Option<Json>,
    pub body: Option<Body>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Endpoint {
    pub vessel: VesselId,
    pub side: Side,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Connection {
    pub from: Endpoint,
    pub to: Endpoint,
}

/// `accepts: None` is open (accepts everything); `Some(vec![])` is sealed.
#[derive(Clone, Debug, PartialEq)]
pub struct Vessel {
    pub accepts: Option<Vec<AcceptToken>>,
    pub contains: Vec<Element>,
    pub ports: BTreeMap<Side, Endpoint>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Body {
    pub root: VesselId,
    pub vessels: BTreeMap<VesselId, Vessel>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ProtocolError {
    pub path: String,
    pub message: String,
}

impl ProtocolError {
    pub(crate) fn new(path: impl Into<String>, message: impl Into<String>) -> Self {
        ProtocolError { path: path.into(), message: message.into() }
    }
}

/// Law 6: kinds are equal and the token either omits `type` or equals the element's.
pub fn matches(token: &AcceptToken, element: &Element) -> bool {
    token.kind == element.kind && (token.ty.is_none() || token.ty == element.ty)
}

pub fn is_accepted(vessel: &Vessel, element: &Element) -> bool {
    match &vessel.accepts {
        None => true,
        Some(tokens) => tokens.iter().any(|t| matches(t, element)),
    }
}
