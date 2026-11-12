use crate::body::{Body, Element, Endpoint, PROTOCOL, Vessel};

/// A JSON value. No floats: the kernel never needs them. Object keys keep
/// insertion order.
#[derive(Clone, Debug, PartialEq)]
pub enum Json {
    Null,
    Bool(bool),
    Int(i64),
    Str(String),
    Arr(Vec<Json>),
    Obj(Vec<(String, Json)>),
}

impl Json {
    /// Append the compact JSON text of this value to `out`.
    pub fn write(&self, out: &mut String) {
        match self {
            Json::Null => out.push_str("null"),
            Json::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
            Json::Int(n) => out.push_str(&n.to_string()),
            Json::Str(s) => write_string(s, out),
            Json::Arr(items) => {
                out.push('[');
                for (i, item) in items.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    item.write(out);
                }
                out.push(']');
            }
            Json::Obj(members) => {
                out.push('{');
                for (i, (key, value)) in members.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    write_string(key, out);
                    out.push(':');
                    value.write(out);
                }
                out.push('}');
            }
        }
    }

    #[allow(clippy::inherent_to_string)]
    pub fn to_string(&self) -> String {
        let mut out = String::new();
        self.write(&mut out);
        out
    }
}

fn write_string(s: &str, out: &mut String) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

/// `{"protocol":"paper-doll/v3","body":{...}}`. Absent optional fields, empty
/// `contains` and empty `ports` are omitted; `accepts: Some(vec![])` (sealed)
/// is written as `[]`.
pub fn document_to_json(body: &Body) -> Json {
    Json::Obj(vec![
        ("protocol".into(), Json::Str(PROTOCOL.into())),
        ("body".into(), body_to_json(body)),
    ])
}

fn body_to_json(body: &Body) -> Json {
    let vessels = body.vessels.iter().map(|(id, v)| (id.clone(), vessel_to_json(v))).collect();
    Json::Obj(vec![
        ("root".into(), Json::Str(body.root.clone())),
        ("vessels".into(), Json::Obj(vessels)),
    ])
}

fn vessel_to_json(vessel: &Vessel) -> Json {
    let mut members = Vec::new();
    if let Some(tokens) = &vessel.accepts {
        let tokens = tokens
            .iter()
            .map(|t| {
                let mut m = vec![("kind".to_string(), Json::Str(t.kind.clone()))];
                if let Some(ty) = &t.ty {
                    m.push(("type".into(), Json::Str(ty.clone())));
                }
                Json::Obj(m)
            })
            .collect();
        members.push(("accepts".into(), Json::Arr(tokens)));
    }
    if !vessel.contains.is_empty() {
        members.push(("contains".into(), Json::Arr(vessel.contains.iter().map(element_to_json).collect())));
    }
    if !vessel.ports.is_empty() {
        let ports = vessel
            .ports
            .iter()
            .map(|(side, endpoint)| (side.as_str().to_string(), endpoint_to_json(endpoint)))
            .collect();
        members.push(("ports".into(), Json::Obj(ports)));
    }
    Json::Obj(members)
}

fn endpoint_to_json(endpoint: &Endpoint) -> Json {
    Json::Obj(vec![
        ("vessel".into(), Json::Str(endpoint.vessel.clone())),
        ("side".into(), Json::Str(endpoint.side.as_str().into())),
    ])
}

fn element_to_json(element: &Element) -> Json {
    let mut members = vec![("kind".to_string(), Json::Str(element.kind.clone()))];
    if let Some(ty) = &element.ty {
        members.push(("type".into(), Json::Str(ty.clone())));
    }
    if let Some(id) = &element.id {
        members.push(("id".into(), Json::Str(id.clone())));
    }
    if let Some(data) = &element.data {
        members.push(("data".into(), data.clone()));
    }
    if let Some(body) = &element.body {
        members.push(("body".into(), body_to_json(body)));
    }
    Json::Obj(members)
}
