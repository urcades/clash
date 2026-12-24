//! What the movement bench (game/bench/build.mjs) needs from the server: the
//! default body's voxels (both forms), the rig's anatomy and the `arms`
//! frame as the page gets them, and the armour suits' voxels, as JSON.
//!
//!   cargo run --release -p duel --example bodies_dump > /tmp/bodies.json
use duel::{anatomy, armour, arms, build, lab, schema, sculpt, voxels};

fn main() {
    let og = armour::origins();
    let mut out = String::from("{\"voxel_mm\":");
    out += &voxels::VOXEL_MM.to_string();
    out += ",\"anatomy\":";
    out += &anatomy::anatomy_json().to_string();
    let db = schema::memory();
    arms::seed(&db).unwrap();
    lab::seed(&db).unwrap();
    out += ",\"arms\":";
    out += &db.read(|r| arms::arms_json(r)).unwrap().to_string();
    out += ",\"parts\":[";
    out += &anatomy::PARTS.iter().map(|p| format!("\"{}\"", p.id)).collect::<Vec<_>>().join(",");
    out += "],\"origins\":";
    out += &format!("{:?}", og);
    out += ",\"bodies\":{";
    let forms = [("male", sculpt::MALE), ("female", sculpt::FEMALE)];
    let mut first = true;
    for (name, form) in forms {
        let b = build::DEFAULT.in_form(form);
        let fills = voxels::fills_for(&b);
        if !first { out += ","; }
        first = false;
        out += &format!("\"{name}\":{{\"voxels\":[");
        let mut v = Vec::new();
        for (p, fill) in fills.iter().enumerate() {
            for ((x, y, z), t) in fill {
                v.push(format!("[{p},{x},{y},{z},{}]", *t as u8));
            }
        }
        out += &v.join(",");
        out += "],\"suits\":{";
        let mut s = Vec::new();
        for suit in 1..5u8 {
            let mut cells = Vec::new();
            for (piece, _stuff, cs) in armour::build(&fills, &armour::whole(suit)) {
                for c in cs {
                    cells.push(format!("[{piece},{},{},{},{},{},{},{}]", c.part, c.at[0], c.at[1], c.at[2], c.rgb[0], c.rgb[1], c.rgb[2]));
                }
            }
            s.push(format!("\"{}\":[{}]", armour::SUITS[suit as usize], cells.join(",")));
        }
        out += &s.join(",");
        out += "}}";
    }
    out += "}}";
    println!("{out}");
}
