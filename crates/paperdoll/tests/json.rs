use paperdoll::*;
use std::collections::BTreeMap;

fn ep(v: &str, side: Side) -> Endpoint {
    Endpoint { vessel: v.to_string(), side }
}

fn vessel() -> Vessel {
    Vessel { accepts: None, contains: vec![], ports: BTreeMap::new() }
}

#[test]
fn strings_are_escaped() {
    let json = Json::Str("a\"b\\c\n\u{1}".into());
    assert_eq!(json.to_string(), r#""a\"b\\c\n\u0001""#);
    let mut out = String::new();
    Json::Str("\t\r\u{8}\u{c}é".into()).write(&mut out);
    assert_eq!(out, "\"\\t\\r\\b\\f\u{e9}\"");
}

#[test]
fn integers_and_nesting() {
    let json = Json::Obj(vec![(
        "a".into(),
        Json::Arr(vec![Json::Int(-3), Json::Null, Json::Bool(true)]),
    )]);
    assert_eq!(json.to_string(), r#"{"a":[-3,null,true]}"#);
    assert_eq!(Json::Obj(vec![]).to_string(), "{}");
    assert_eq!(Json::Arr(vec![]).to_string(), "[]");
    assert_eq!(Json::Int(i64::MIN).to_string(), "-9223372036854775808");
}

fn two_vessel_body() -> Body {
    let mut neck = vessel();
    neck.ports.insert(Side::Bottom, ep("torso", Side::Top));
    let mut torso = vessel();
    torso.ports.insert(Side::Top, ep("neck", Side::Bottom));
    Body {
        root: "torso".into(),
        vessels: BTreeMap::from([("neck".to_string(), neck), ("torso".to_string(), torso)]),
    }
}

#[test]
fn document_shape() {
    let doc = document_to_json(&two_vessel_body());
    assert_eq!(
        doc.to_string(),
        concat!(
            r#"{"protocol":"paper-doll/v3","body":{"root":"torso","vessels":{"#,
            r#""neck":{"ports":{"bottom":{"vessel":"torso","side":"top"}}},"#,
            r#""torso":{"ports":{"top":{"vessel":"neck","side":"bottom"}}}}}}"#
        )
    );
    let Json::Obj(top) = doc else { panic!("document is an object") };
    let keys: Vec<&str> = top.iter().map(|(k, _)| k.as_str()).collect();
    assert_eq!(keys, ["protocol", "body"]);
}

#[test]
fn omits_absent_fields() {
    let body = Body {
        root: "a".into(),
        vessels: BTreeMap::from([("a".to_string(), vessel())]),
    };
    assert_eq!(
        document_to_json(&body).to_string(),
        r#"{"protocol":"paper-doll/v3","body":{"root":"a","vessels":{"a":{}}}}"#
    );
}

#[test]
fn writes_elements_accepts_and_nested_bodies() {
    let inner = Body { root: "pocket".into(), vessels: BTreeMap::from([("pocket".to_string(), vessel())]) };
    let mut v = vessel();
    v.accepts = Some(vec![
        AcceptToken { kind: "item".into(), ty: Some("helm".into()) },
        AcceptToken { kind: "tissue".into(), ty: None },
    ]);
    v.contains = vec![
        Element {
            kind: "item".into(),
            ty: Some("helm".into()),
            id: Some("iron-helm".into()),
            data: Some(Json::Obj(vec![("hp".into(), Json::Int(3))])),
            body: Some(inner),
        },
        Element { kind: "tissue".into(), ty: None, id: None, data: None, body: None },
    ];
    let sealed = vessel_with_accepts_empty();
    let body = Body {
        root: "head".into(),
        vessels: BTreeMap::from([("head".to_string(), v), ("sealed".to_string(), sealed)]),
    };
    assert_eq!(
        document_to_json(&body).to_string(),
        concat!(
            r#"{"protocol":"paper-doll/v3","body":{"root":"head","vessels":{"#,
            r#""head":{"accepts":[{"kind":"item","type":"helm"},{"kind":"tissue"}],"#,
            r#""contains":[{"kind":"item","type":"helm","id":"iron-helm","data":{"hp":3},"#,
            r#""body":{"root":"pocket","vessels":{"pocket":{}}}},{"kind":"tissue"}]},"#,
            r#""sealed":{"accepts":[]}}}}"#
        )
    );
}

fn vessel_with_accepts_empty() -> Vessel {
    Vessel { accepts: Some(vec![]), ..vessel() }
}

#[test]
fn matches_published_schema() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let schema = root.join("../../.reference/paperdoll/schema/paper-doll-v3.schema.json");
    if !schema.exists() {
        println!("skipping matches_published_schema: .reference/ is absent");
        return;
    }
    let mut v = vessel();
    v.accepts = Some(vec![AcceptToken { kind: "item".into(), ty: Some("helm".into()) }]);
    v.contains = vec![Element {
        kind: "item".into(),
        ty: Some("helm".into()),
        id: Some("iron-helm".into()),
        data: Some(Json::Arr(vec![Json::Null, Json::Str("x\n\"y\"".into()), Json::Int(7)])),
        body: Some(two_vessel_body()),
    }];
    let mut body = two_vessel_body();
    body.vessels.insert("head".into(), v);
    assert_eq!(validate(&body), vec![]);

    let file = std::env::temp_dir().join(format!("paperdoll-schema-{}.json", std::process::id()));
    std::fs::write(&file, document_to_json(&body).to_string()).unwrap();
    let output = std::process::Command::new("node")
        .arg(root.join("tests/schema.mjs"))
        .arg(&file)
        .output()
        .expect("node is required for the schema check");
    let _ = std::fs::remove_file(&file);
    assert!(
        output.status.success(),
        "schema check failed: {}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}
