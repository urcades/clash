use crate::body::{Body, Connection, Element, Endpoint, ProtocolError, Vessel, VesselId, is_accepted, is_id};
use crate::validate::{derive_connections, validate};

type Result<T> = std::result::Result<T, ProtocolError>;

fn err<T>(path: &str, message: impl Into<String>) -> Result<T> {
    Err(ProtocolError::new(path, message))
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct InsertVessel {
    pub id: Option<VesselId>,
    pub at: Option<Endpoint>,
}

// Topology operations. Each returns what it removed or overwrote so callers
// can build the inverse without diffing. The input body is never modified.

pub fn connect(body: &Body, from: &Endpoint, to: &Endpoint) -> Result<(Body, Vec<Connection>)> {
    check_endpoint(body, from, "from")?;
    check_endpoint(body, to, "to")?;
    if from.vessel == to.vessel {
        return err("from", format!("Cannot connect vessel \"{}\" to itself.", from.vessel));
    }
    if to.side != from.side.opposite() {
        return err(
            "to",
            format!(
                "Connections must be face-opposite; {} must connect to {}.",
                from.side.as_str(),
                from.side.opposite().as_str()
            ),
        );
    }

    let mut next = body.clone();
    let mut displaced: Vec<Connection> = Vec::new();
    for endpoint in [from, to] {
        if let Some(removed) = clear_port(&mut next, endpoint)
            && !displaced.iter().any(|c| same_connection(c, &removed))
        {
            displaced.push(removed);
        }
    }
    set_port(&mut next, from, to);
    set_port(&mut next, to, from);
    Ok((next, displaced))
}

pub fn disconnect(body: &Body, endpoint: &Endpoint) -> Result<(Body, Option<Connection>)> {
    check_endpoint(body, endpoint, "endpoint")?;
    let mut next = body.clone();
    let removed = clear_port(&mut next, endpoint);
    Ok((next, removed))
}

/// Add a vessel (its `ports` are ignored). With `at`, it is wired to that
/// endpoint; if the endpoint was occupied the old neighbour is re-attached to
/// the new vessel and the replaced connection is returned.
pub fn insert_vessel(
    body: &Body,
    mut vessel: Vessel,
    options: InsertVessel,
) -> Result<(Body, VesselId, Option<Connection>)> {
    let id = options.id.unwrap_or_else(|| next_vessel_id(body));
    if !is_id(&id) {
        return err(
            "id",
            format!("Id \"{id}\" must start with a lowercase letter and contain only lowercase letters, numbers, and hyphens."),
        );
    }
    if body.vessels.contains_key(&id) {
        return err("id", format!("Id \"{id}\" is already used by an existing vessel."));
    }
    if let Some(at) = &options.at {
        check_endpoint(body, at, "at")?;
    }

    vessel.ports.clear();
    let mut next = body.clone();
    next.vessels.insert(id.clone(), vessel);

    let mut bridged = None;
    if let Some(at) = options.at {
        let prior = body.vessels[&at.vessel].ports.get(&at.side).cloned();
        if let Some(prior) = prior {
            bridged = Some(Connection { from: at.clone(), to: prior.clone() });
            let here = Endpoint { vessel: id.clone(), side: at.side };
            next = connect(&next, &here, &prior)?.0;
        }
        let facing = Endpoint { vessel: id.clone(), side: at.side.opposite() };
        next = connect(&next, &at, &facing)?.0;
    }
    Ok((next, id, bridged))
}

/// Remove a vessel and every port that pointed at it. The root cannot be
/// deleted. With `collapse_opposite_neighbors`, a vessel sitting between two
/// neighbours on opposite faces has them joined to each other.
pub fn delete_vessel(
    body: &Body,
    id: &str,
    collapse_opposite_neighbors: bool,
) -> Result<(Body, Vessel, Option<Connection>)> {
    if id == body.root {
        return err("id", format!("Cannot delete root vessel \"{id}\"."));
    }
    let Some(deleted) = body.vessels.get(id) else {
        return err("id", format!("Vessel \"{id}\" does not exist."));
    };

    // (deleted-side endpoint, neighbour endpoint) for each connection through `id`
    let through: Vec<(Endpoint, Endpoint)> = derive_connections(body)
        .into_iter()
        .filter_map(|c| {
            if c.from.vessel == id {
                Some((c.from, c.to))
            } else if c.to.vessel == id {
                Some((c.to, c.from))
            } else {
                None
            }
        })
        .collect();

    let mut next = body.clone();
    next.vessels.remove(id);
    for remaining in next.vessels.values_mut() {
        remaining.ports.retain(|_, port| port.vessel != id);
    }

    if collapse_opposite_neighbors
        && let [(first_deleted, first), (second_deleted, second)] = &through[..]
        && first.vessel != second.vessel
        && first_deleted.side == second_deleted.side.opposite()
    {
        let collapsed = Connection { from: first.clone(), to: second.clone() };
        let (joined, _) = connect(&next, first, second)?;
        return Ok((joined, deleted.clone(), Some(collapsed)));
    }
    Ok((next, deleted.clone(), None))
}

// Containment operations

pub fn insert_element(body: &Body, vessel: &str, element: Element, at: Option<usize>) -> Result<Body> {
    let target = get_vessel(body, vessel)?;
    check_element(&element)?;
    check_accepted(target, &element, vessel)?;
    check_unique_id(target, &element, vessel)?;

    let len = target.contains.len();
    let index = at.unwrap_or(len);
    if index > len {
        return err("at", format!("Insert position {index} is out of range for vessel \"{vessel}\"."));
    }

    let mut next = body.clone();
    next.vessels.get_mut(vessel).expect("checked above").contains.insert(index, element);
    Ok(next)
}

pub fn remove_element(body: &Body, vessel: &str, index: usize) -> Result<(Body, Element)> {
    let source = get_vessel(body, vessel)?;
    if index >= source.contains.len() {
        return err("index", format!("No element at index {index} in vessel \"{vessel}\"."));
    }
    let mut next = body.clone();
    let removed = next.vessels.get_mut(vessel).expect("checked above").contains.remove(index);
    Ok((next, removed))
}

/// Move an element to the end of another vessel's contents (or to the end of
/// its own). Everything is checked before anything is changed.
pub fn move_element(body: &Body, from: &str, index: usize, to: &str) -> Result<Body> {
    let source = get_vessel(body, from)?;
    let Some(element) = source.contains.get(index) else {
        return err("index", format!("No element at index {index} in vessel \"{from}\"."));
    };
    let destination = get_vessel(body, to)?;
    check_accepted(destination, element, to)?;
    if from != to {
        check_unique_id(destination, element, to)?;
    }

    let mut next = body.clone();
    let moved = next.vessels.get_mut(from).expect("checked above").contains.remove(index);
    next.vessels.get_mut(to).expect("checked above").contains.push(moved);
    Ok(next)
}

// Internals

fn get_vessel<'a>(body: &'a Body, id: &str) -> Result<&'a Vessel> {
    match body.vessels.get(id) {
        Some(v) => Ok(v),
        None => err("vessel", format!("Vessel \"{id}\" does not exist.")),
    }
}

fn check_endpoint(body: &Body, endpoint: &Endpoint, label: &str) -> Result<()> {
    if body.vessels.contains_key(&endpoint.vessel) {
        Ok(())
    } else {
        err(label, format!("{label} references missing vessel \"{}\".", endpoint.vessel))
    }
}

fn check_element(element: &Element) -> Result<()> {
    if !is_id(&element.kind) {
        return err("element.kind", "Contained element kind must be a lowercase id.");
    }
    if element.ty.as_deref().is_some_and(|t| !is_id(t)) {
        return err("element.type", "Contained element type must be a lowercase id.");
    }
    if element.id.as_deref().is_some_and(|i| !is_id(i)) {
        return err("element.id", "Contained element id must be a lowercase id (it is an address segment).");
    }
    if let Some(inner) = &element.body {
        let errors = validate(inner);
        if let Some(first) = errors.into_iter().next() {
            return err(
                &first.path.replacen("$.body", "element.body", 1),
                first.message,
            );
        }
    }
    Ok(())
}

fn check_unique_id(vessel: &Vessel, element: &Element, vessel_id: &str) -> Result<()> {
    match &element.id {
        Some(id) if vessel.contains.iter().any(|e| e.id.as_ref() == Some(id)) => err(
            "element.id",
            format!("Element id \"{id}\" is already used in vessel \"{vessel_id}\" (law 8)."),
        ),
        _ => Ok(()),
    }
}

fn check_accepted(vessel: &Vessel, element: &Element, vessel_id: &str) -> Result<()> {
    if is_accepted(vessel, element) {
        return Ok(());
    }
    let label = match &element.ty {
        Some(t) => format!("{}/{}", element.kind, t),
        None => element.kind.clone(),
    };
    err("element", format!("Element \"{label}\" is not accepted by vessel \"{vessel_id}\"."))
}

fn next_vessel_id(body: &Body) -> VesselId {
    (1..)
        .map(|n| format!("vessel-{n}"))
        .find(|id| !body.vessels.contains_key(id))
        .expect("unbounded range")
}

/// Remove the port at `endpoint` and its reciprocal; return the connection removed.
fn clear_port(body: &mut Body, endpoint: &Endpoint) -> Option<Connection> {
    let current = body.vessels.get_mut(&endpoint.vessel)?.ports.remove(&endpoint.side)?;
    if let Some(other) = body.vessels.get_mut(&current.vessel) {
        let reciprocal = other.ports.get(&current.side);
        if reciprocal.is_some_and(|r| r.vessel == endpoint.vessel && r.side == endpoint.side) {
            other.ports.remove(&current.side);
        }
    }
    Some(Connection { from: endpoint.clone(), to: current })
}

fn set_port(body: &mut Body, from: &Endpoint, to: &Endpoint) {
    if let Some(vessel) = body.vessels.get_mut(&from.vessel) {
        vessel.ports.insert(from.side, to.clone());
    }
}

fn same_connection(a: &Connection, b: &Connection) -> bool {
    (a.from == b.from && a.to == b.to) || (a.from == b.to && a.to == b.from)
}
