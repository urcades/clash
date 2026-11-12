use std::collections::{BTreeMap, BTreeSet, VecDeque};

use crate::body::{Body, Connection, Endpoint, ProtocolError, Side, Vessel, VesselId, is_accepted, is_id};

#[derive(Clone, Debug, PartialEq)]
pub struct Layout {
    pub figure: BTreeMap<VesselId, (i32, i32)>,
    /// Port-less vessels outside the root component, sorted by id.
    pub free: Vec<VesselId>,
    pub connections: Vec<Connection>,
}

/// Check all eight laws; an empty result means the body is valid. Paths use
/// `$.body` for the body, dot-separated names and decimal indices.
pub fn validate(body: &Body) -> Vec<ProtocolError> {
    let mut errors = Vec::new();
    validate_body(body, "$.body", &mut errors);
    errors
}

/// Position every vessel reachable from the root (breadth-first, `top` = y-1,
/// `bottom` = y+1, `left` = x-1, `right` = x+1). For a valid body this is exact;
/// for an invalid one it is best-effort and conflicting ports are skipped.
pub fn derive_layout(body: &Body) -> Layout {
    layout(body, "$.body").0
}

fn validate_body(body: &Body, path: &str, errors: &mut Vec<ProtocolError>) {
    // Law 1
    if !is_id(&body.root) {
        errors.push(ProtocolError::new(format!("{path}.root"), "Root must be a valid vessel id."));
    } else if !body.vessels.contains_key(&body.root) {
        errors.push(ProtocolError::new(
            format!("{path}.root"),
            format!("Root vessel \"{}\" does not exist.", body.root),
        ));
    }

    for (id, vessel) in &body.vessels {
        let vessel_path = format!("{path}.vessels.{id}");
        if !is_id(id) {
            errors.push(ProtocolError::new(
                &vessel_path,
                "Id must start with a lowercase letter and contain only lowercase letters, numbers, and hyphens.",
            ));
        }
        validate_vessel(vessel, &vessel_path, errors);
    }

    if !errors.is_empty() {
        return;
    }
    validate_ports(body, path, errors);
    if !errors.is_empty() {
        return;
    }
    errors.extend(layout(body, path).1);
}

fn validate_vessel(vessel: &Vessel, path: &str, errors: &mut Vec<ProtocolError>) {
    let before = errors.len();

    if let Some(tokens) = &vessel.accepts {
        for (i, token) in tokens.iter().enumerate() {
            let p = format!("{path}.accepts.{i}");
            if !is_id(&token.kind) {
                errors.push(ProtocolError::new(format!("{p}.kind"), "Accept token kind must be a lowercase id."));
            }
            if token.ty.as_deref().is_some_and(|t| !is_id(t)) {
                errors.push(ProtocolError::new(format!("{p}.type"), "Accept token type must be a lowercase id."));
            }
        }
    }

    let mut seen: BTreeSet<&str> = BTreeSet::new();
    for (i, element) in vessel.contains.iter().enumerate() {
        let p = format!("{path}.contains.{i}");
        if !is_id(&element.kind) {
            errors.push(ProtocolError::new(format!("{p}.kind"), "Contained element kind must be a lowercase id."));
        }
        if element.ty.as_deref().is_some_and(|t| !is_id(t)) {
            errors.push(ProtocolError::new(format!("{p}.type"), "Contained element type must be a lowercase id."));
        }
        if let Some(id) = element.id.as_deref() {
            // Law 8
            if !is_id(id) {
                errors.push(ProtocolError::new(
                    format!("{p}.id"),
                    "Contained element id must be a lowercase id (it is an address segment).",
                ));
            } else if !seen.insert(id) {
                errors.push(ProtocolError::new(
                    format!("{p}.id"),
                    format!("Duplicate element id \"{id}\" within this vessel; ids must be unique per vessel (law 8)."),
                ));
            }
        }
        // Law 7
        if let Some(inner) = &element.body {
            validate_body(inner, &format!("{p}.body"), errors);
        }
    }

    // Law 6, only once the vessel's own structure is sound
    if errors.len() == before && vessel.accepts.is_some() {
        for (i, element) in vessel.contains.iter().enumerate() {
            if !is_accepted(vessel, element) {
                let label = match &element.ty {
                    Some(t) => format!("{}/{}", element.kind, t),
                    None => element.kind.clone(),
                };
                errors.push(ProtocolError::new(
                    format!("{path}.contains.{i}"),
                    format!("Element \"{label}\" does not match any accept token of this vessel."),
                ));
            }
        }
    }
}

/// Laws 2 and 3.
fn validate_ports(body: &Body, path: &str, errors: &mut Vec<ProtocolError>) {
    for (id, vessel) in &body.vessels {
        for (side, port) in &vessel.ports {
            let port_path = format!("{path}.vessels.{id}.ports.{}", side.as_str());
            let Some(target) = body.vessels.get(&port.vessel) else {
                errors.push(ProtocolError::new(
                    port_path,
                    format!("References missing vessel \"{}\".", port.vessel),
                ));
                continue;
            };
            if port.side != side.opposite() {
                errors.push(ProtocolError::new(
                    &port_path,
                    format!(
                        "Connections must be face-opposite; {} must connect to {}.",
                        side.as_str(),
                        side.opposite().as_str()
                    ),
                ));
            }
            let reciprocated = target
                .ports
                .get(&port.side)
                .is_some_and(|back| back.vessel == *id && back.side == *side);
            if !reciprocated {
                errors.push(ProtocolError::new(
                    port_path,
                    format!("Must be reciprocated by {}.{}.", port.vessel, port.side.as_str()),
                ));
            }
        }
    }
}

/// Laws 4 and 5, plus the layout itself.
fn layout(body: &Body, path: &str) -> (Layout, Vec<ProtocolError>) {
    let mut errors = Vec::new();
    let mut figure: BTreeMap<VesselId, (i32, i32)> = BTreeMap::new();
    let mut occupied: BTreeMap<(i32, i32), VesselId> = BTreeMap::new();
    let mut queue: VecDeque<VesselId> = VecDeque::new();

    figure.insert(body.root.clone(), (0, 0));
    occupied.insert((0, 0), body.root.clone());
    queue.push_back(body.root.clone());

    while let Some(id) = queue.pop_front() {
        let Some(vessel) = body.vessels.get(&id) else {
            errors.push(ProtocolError::new(
                format!("{path}.vessels.{id}"),
                format!("Vessel \"{id}\" does not exist."),
            ));
            figure.remove(&id);
            continue;
        };
        let (x, y) = figure[&id];
        for (side, target) in &vessel.ports {
            let (dx, dy) = side.vector();
            let expected = (x + dx, y + dy);
            let port_path = format!("{path}.vessels.{id}.ports.{}", side.as_str());

            if let Some(&existing) = figure.get(&target.vessel) {
                if existing != expected {
                    errors.push(ProtocolError::new(
                        port_path,
                        format!(
                            "Connection implies {} at {},{}, but it already resolves to {},{}.",
                            target.vessel, expected.0, expected.1, existing.0, existing.1
                        ),
                    ));
                }
                continue;
            }
            if let Some(other) = occupied.get(&expected) {
                errors.push(ProtocolError::new(
                    port_path,
                    format!(
                        "Layout collision: {} and {} both resolve to {},{}.",
                        target.vessel, other, expected.0, expected.1
                    ),
                ));
                continue;
            }
            figure.insert(target.vessel.clone(), expected);
            occupied.insert(expected, target.vessel.clone());
            queue.push_back(target.vessel.clone());
        }
    }

    // BTreeMap iteration is already sorted by id.
    let mut free = Vec::new();
    for (id, vessel) in &body.vessels {
        if figure.contains_key(id) {
            continue;
        }
        if vessel.ports.is_empty() {
            free.push(id.clone());
        } else {
            errors.push(ProtocolError::new(
                format!("{path}.vessels.{id}"),
                format!(
                    "Ported vessel is not reachable from root \"{}\". Free vessels must have no ports.",
                    body.root
                ),
            ));
        }
    }

    (Layout { figure, free, connections: derive_connections(body) }, errors)
}

/// Each connection once, in vessel-id then side order.
pub(crate) fn derive_connections(body: &Body) -> Vec<Connection> {
    let mut seen: BTreeSet<((VesselId, Side), (VesselId, Side))> = BTreeSet::new();
    let mut connections = Vec::new();
    for (id, vessel) in &body.vessels {
        for (side, port) in &vessel.ports {
            let a = (id.clone(), *side);
            let b = (port.vessel.clone(), port.side);
            let key = if a <= b { (a, b) } else { (b, a) };
            if seen.insert(key) {
                connections.push(Connection {
                    from: Endpoint { vessel: id.clone(), side: *side },
                    to: port.clone(),
                });
            }
        }
    }
    connections
}
