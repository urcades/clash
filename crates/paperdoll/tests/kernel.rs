use paperdoll::*;
use std::collections::BTreeMap;

fn ep(v: &str, side: Side) -> Endpoint {
    Endpoint { vessel: v.to_string(), side }
}

fn vessel() -> Vessel {
    Vessel { accepts: None, contains: vec![], ports: BTreeMap::new() }
}

fn el(kind: &str, ty: Option<&str>, id: Option<&str>) -> Element {
    Element {
        kind: kind.into(),
        ty: ty.map(String::from),
        id: id.map(String::from),
        data: None,
        body: None,
    }
}

fn body_of(root: &str, ids: &[&str]) -> Body {
    Body {
        root: root.into(),
        vessels: ids.iter().map(|i| (i.to_string(), vessel())).collect(),
    }
}

/// Wire both directions without any checking, so invalid bodies can be built.
fn wire(body: &mut Body, a: &str, sa: Side, b: &str, sb: Side) {
    body.vessels.get_mut(a).unwrap().ports.insert(sa, ep(b, sb));
    body.vessels.get_mut(b).unwrap().ports.insert(sb, ep(a, sa));
}

/// torso (root) with neck above it and hips below it.
fn column() -> Body {
    let mut b = body_of("torso", &["torso", "neck", "hips"]);
    wire(&mut b, "torso", Side::Top, "neck", Side::Bottom);
    wire(&mut b, "torso", Side::Bottom, "hips", Side::Top);
    b
}

#[test]
fn single_root_is_valid() {
    assert_eq!(validate(&body_of("torso", &["torso"])), vec![]);
    assert_eq!(validate(&column()), vec![]);
}

#[test]
fn missing_root_is_rejected() {
    let errors = validate(&body_of("ghost", &["torso"]));
    assert!(!errors.is_empty());
    assert!(errors.iter().any(|e| e.path == "$.body.root"));
}

#[test]
fn one_sided_port_is_rejected() {
    let mut b = body_of("torso", &["torso", "neck"]);
    b.vessels.get_mut("torso").unwrap().ports.insert(Side::Top, ep("neck", Side::Bottom));
    assert!(!validate(&b).is_empty());
}

#[test]
fn non_opposite_sides_are_rejected() {
    let mut b = body_of("torso", &["torso", "neck"]);
    wire(&mut b, "torso", Side::Top, "neck", Side::Left);
    assert!(!validate(&b).is_empty());
}

#[test]
fn overlapping_layout_is_rejected() {
    // c (via a.left) and d (via b.top) both land at (-1,-1).
    let mut b = body_of("torso", &["torso", "a", "b", "c", "d"]);
    wire(&mut b, "torso", Side::Top, "a", Side::Bottom);
    wire(&mut b, "torso", Side::Left, "b", Side::Right);
    wire(&mut b, "a", Side::Left, "c", Side::Right);
    wire(&mut b, "b", Side::Top, "d", Side::Bottom);
    let errors = validate(&b);
    assert!(!errors.is_empty());
    assert!(errors.iter().any(|e| e.message.contains("collision")));
}

#[test]
fn ported_but_unreachable_is_rejected() {
    let mut b = body_of("torso", &["torso", "x", "y"]);
    wire(&mut b, "x", Side::Top, "y", Side::Bottom);
    assert!(!validate(&b).is_empty());

    let ok = body_of("torso", &["torso", "loose"]);
    assert_eq!(validate(&ok), vec![]);
    assert_eq!(derive_layout(&ok).free, vec!["loose".to_string()]);
}

#[test]
fn unaccepted_element_is_rejected() {
    let mut b = body_of("torso", &["torso"]);
    let v = b.vessels.get_mut("torso").unwrap();
    v.accepts = Some(vec![AcceptToken { kind: "tissue".into(), ty: None }]);
    v.contains.push(el("item", Some("helm"), None));
    assert!(!validate(&b).is_empty());

    // sealed vessel accepts nothing; open vessel accepts anything
    let v = b.vessels.get_mut("torso").unwrap();
    v.contains = vec![el("tissue", Some("skin"), None)];
    assert_eq!(validate(&b), vec![]);
    b.vessels.get_mut("torso").unwrap().accepts = Some(vec![]);
    assert!(!validate(&b).is_empty());
    b.vessels.get_mut("torso").unwrap().accepts = None;
    assert_eq!(validate(&b), vec![]);
}

#[test]
fn nested_bodies_are_validated_recursively() {
    let mut b = body_of("torso", &["torso"]);
    let mut inner = el("pack", None, Some("pack"));
    inner.body = Some(body_of("ghost", &["a"]));
    b.vessels.get_mut("torso").unwrap().contains.push(inner);
    let errors = validate(&b);
    assert!(errors.iter().any(|e| e.path.starts_with("$.body.vessels.torso.contains.0.body")));
}

#[test]
fn duplicate_element_id_is_rejected() {
    let mut b = body_of("torso", &["torso", "head"]);
    let v = b.vessels.get_mut("torso").unwrap();
    v.contains.push(el("tissue", None, Some("skin")));
    v.contains.push(el("tissue", None, Some("skin")));
    assert!(!validate(&b).is_empty());

    // reuse across vessels is fine
    let mut ok = body_of("torso", &["torso", "head"]);
    ok.vessels.get_mut("torso").unwrap().contains.push(el("tissue", None, Some("skin")));
    ok.vessels.get_mut("head").unwrap().contains.push(el("tissue", None, Some("skin")));
    assert_eq!(validate(&ok), vec![]);
}

#[test]
fn derive_layout_assigns_coordinates() {
    let layout = derive_layout(&column());
    assert_eq!(layout.figure["torso"], (0, 0));
    assert_eq!(layout.figure["neck"], (0, -1));
    assert_eq!(layout.figure["hips"], (0, 1));
    assert_eq!(layout.connections.len(), 2);
}

#[test]
fn id_grammar() {
    assert!(is_id("left-hand2"));
    assert!(!is_id(""));
    assert!(!is_id("Hand"));
    assert!(!is_id("2hand"));
    assert!(!is_id("a_b"));
    assert_eq!(Side::Top.opposite(), Side::Bottom);
    assert_eq!(Side::Left.as_str(), "left");
}

#[test]
fn connect_displaces_occupied_endpoints() {
    let mut b = column();
    b.vessels.insert("cap".into(), vessel());
    // cap's bottom onto torso's top, which is occupied by neck.
    let (next, displaced) = connect(&b, &ep("torso", Side::Top), &ep("cap", Side::Bottom)).unwrap();
    assert_eq!(displaced.len(), 1);
    assert_eq!(displaced[0].from, ep("torso", Side::Top));
    assert_eq!(displaced[0].to, ep("neck", Side::Bottom));
    assert_eq!(next.vessels["torso"].ports[&Side::Top], ep("cap", Side::Bottom));
    assert_eq!(next.vessels["cap"].ports[&Side::Bottom], ep("torso", Side::Top));
    assert!(next.vessels["neck"].ports.is_empty());
    assert_eq!(validate(&next), vec![]);
    assert!(b.vessels["cap"].ports.is_empty());
}

#[test]
fn connect_requires_opposite_sides() {
    let b = column();
    assert!(connect(&b, &ep("torso", Side::Top), &ep("neck", Side::Top)).is_err());
    assert!(connect(&b, &ep("torso", Side::Top), &ep("torso", Side::Bottom)).is_err());
    assert!(connect(&b, &ep("torso", Side::Top), &ep("nobody", Side::Bottom)).is_err());
}

#[test]
fn disconnect_empty_endpoint_is_noop() {
    let b = column();
    let (next, removed) = disconnect(&b, &ep("torso", Side::Left)).unwrap();
    assert_eq!(next, b);
    assert_eq!(removed, None);
    let (next, removed) = disconnect(&b, &ep("torso", Side::Top)).unwrap();
    assert!(!next.vessels["torso"].ports.contains_key(&Side::Top));
    assert!(next.vessels["neck"].ports.is_empty());
    assert_eq!(removed.unwrap().to, ep("neck", Side::Bottom));
}

#[test]
fn insert_vessel_picks_vessel_n() {
    let b = body_of("torso", &["torso", "vessel-1"]);
    let (next, id, bridged) = insert_vessel(&b, vessel(), InsertVessel::default()).unwrap();
    assert_eq!(id, "vessel-2");
    assert!(next.vessels.contains_key("vessel-2"));
    assert_eq!(bridged, None);
    assert!(insert_vessel(&b, vessel(), InsertVessel { id: Some("torso".into()), at: None }).is_err());
    assert!(insert_vessel(&b, vessel(), InsertVessel { id: Some("Bad".into()), at: None }).is_err());
}

#[test]
fn insert_vessel_at_occupied_endpoint_splits() {
    let b = column();
    let opts = InsertVessel { id: Some("collar".into()), at: Some(ep("torso", Side::Top)) };
    let (next, id, bridged) = insert_vessel(&b, vessel(), opts).unwrap();
    assert_eq!(id, "collar");
    let bridged = bridged.unwrap();
    assert_eq!(bridged.from, ep("torso", Side::Top));
    assert_eq!(bridged.to, ep("neck", Side::Bottom));
    assert_eq!(next.vessels["torso"].ports[&Side::Top], ep("collar", Side::Bottom));
    assert_eq!(next.vessels["collar"].ports[&Side::Top], ep("neck", Side::Bottom));
    assert_eq!(next.vessels["neck"].ports[&Side::Bottom], ep("collar", Side::Top));
    assert_eq!(validate(&next), vec![]);
    assert_eq!(derive_layout(&next).figure["neck"], (0, -2));
}

#[test]
fn insert_vessel_at_empty_endpoint_attaches() {
    let b = body_of("torso", &["torso"]);
    let opts = InsertVessel { id: Some("arm".into()), at: Some(ep("torso", Side::Right)) };
    let (next, _, bridged) = insert_vessel(&b, vessel(), opts).unwrap();
    assert_eq!(bridged, None);
    assert_eq!(derive_layout(&next).figure["arm"], (1, 0));
    assert_eq!(validate(&next), vec![]);
}

#[test]
fn delete_vessel_refuses_root() {
    assert!(delete_vessel(&column(), "torso", false).is_err());
    assert!(delete_vessel(&column(), "ghost", false).is_err());
}

#[test]
fn delete_vessel_collapses_opposite_neighbours() {
    // Re-root the column on "neck" so the middle vessel "torso" is deletable.
    let mut b = column();
    b.root = "neck".into();
    let (next, removed, collapsed) = delete_vessel(&b, "torso", true).unwrap();
    let collapsed = collapsed.expect("neighbours should be connected");
    let mut ends = [collapsed.from.vessel.as_str(), collapsed.to.vessel.as_str()];
    ends.sort();
    assert_eq!(ends, ["hips", "neck"]);
    assert_eq!(next.vessels["neck"].ports[&Side::Bottom], ep("hips", Side::Top));
    assert_eq!(next.vessels["hips"].ports[&Side::Top], ep("neck", Side::Bottom));
    assert!(!next.vessels.contains_key("torso"));
    assert_eq!(removed.ports.len(), 2);
    assert_eq!(validate(&next), vec![]);

    // without the flag the neighbours are left unconnected
    let (plain, _, none) = delete_vessel(&b, "torso", false).unwrap();
    assert_eq!(none, None);
    assert!(plain.vessels["neck"].ports.is_empty());
    assert!(plain.vessels["hips"].ports.is_empty());
}

#[test]
fn insert_element_checks_accepts_and_index() {
    let mut b = body_of("torso", &["torso", "head"]);
    b.vessels.get_mut("head").unwrap().accepts =
        Some(vec![AcceptToken { kind: "tissue".into(), ty: None }]);
    assert!(insert_element(&b, "head", el("item", Some("helm"), None), None).is_err());
    assert!(insert_element(&b, "torso", el("item", None, None), Some(1)).is_err());
    assert!(insert_element(&b, "torso", el("Bad", None, None), None).is_err());
    assert!(insert_element(&b, "ghost", el("item", None, None), None).is_err());

    let b = insert_element(&b, "torso", el("item", None, Some("a")), None).unwrap();
    let b = insert_element(&b, "torso", el("item", None, Some("b")), Some(0)).unwrap();
    assert_eq!(b.vessels["torso"].contains[0].id.as_deref(), Some("b"));
    // duplicate id refused
    assert!(insert_element(&b, "torso", el("item", None, Some("a")), None).is_err());
    // invalid nested body refused
    let mut bad = el("pack", None, None);
    bad.body = Some(body_of("ghost", &[]));
    assert!(insert_element(&b, "torso", bad, None).is_err());
}

#[test]
fn remove_element_returns_the_element() {
    let b = insert_element(&body_of("torso", &["torso"]), "torso", el("item", None, Some("a")), None).unwrap();
    assert!(remove_element(&b, "torso", 1).is_err());
    let (next, removed) = remove_element(&b, "torso", 0).unwrap();
    assert_eq!(removed.id.as_deref(), Some("a"));
    assert!(next.vessels["torso"].contains.is_empty());
}

#[test]
fn move_element_appends_and_checks_destination() {
    let mut b = body_of("torso", &["torso", "hand"]);
    b.vessels.get_mut("torso").unwrap().contains.push(el("item", None, Some("sword")));
    let next = move_element(&b, "torso", 0, "hand").unwrap();
    assert!(next.vessels["torso"].contains.is_empty());
    assert_eq!(next.vessels["hand"].contains[0].id.as_deref(), Some("sword"));
}

#[test]
fn move_element_is_atomic_on_failure() {
    let mut b = body_of("torso", &["torso", "hand"]);
    b.vessels.get_mut("torso").unwrap().contains.push(el("item", None, Some("sword")));
    b.vessels.get_mut("hand").unwrap().accepts = Some(vec![]);
    let before = b.clone();
    assert!(move_element(&b, "torso", 0, "hand").is_err());
    assert_eq!(b, before);

    // id collision at destination
    let mut c = body_of("torso", &["torso", "hand"]);
    c.vessels.get_mut("torso").unwrap().contains.push(el("item", None, Some("sword")));
    c.vessels.get_mut("hand").unwrap().contains.push(el("item", None, Some("sword")));
    assert!(move_element(&c, "torso", 0, "hand").is_err());
    assert!(move_element(&c, "torso", 5, "hand").is_err());
    assert!(move_element(&c, "torso", 0, "ghost").is_err());
}

#[test]
fn operations_do_not_mutate_input() {
    let b = column();
    let snapshot = b.clone();
    let _ = connect(&b, &ep("torso", Side::Left), &ep("neck", Side::Right));
    assert_eq!(b, snapshot);
    let _ = disconnect(&b, &ep("torso", Side::Top));
    assert_eq!(b, snapshot);
    let _ = insert_vessel(&b, vessel(), InsertVessel { id: None, at: Some(ep("torso", Side::Top)) });
    assert_eq!(b, snapshot);
    let _ = delete_vessel(&b, "hips", true);
    assert_eq!(b, snapshot);
    let _ = insert_element(&b, "torso", el("item", None, Some("a")), None);
    assert_eq!(b, snapshot);
    let _ = remove_element(&b, "torso", 0);
    assert_eq!(b, snapshot);
    let _ = move_element(&b, "torso", 0, "neck");
    assert_eq!(b, snapshot);
}
