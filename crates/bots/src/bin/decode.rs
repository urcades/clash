//! Each message of a recording decoded: per kind, how many and how many
//! could not be read (a check of net.rs against net.js's own count).
use clash_bots::{net, rec};
fn main() {
    let path = std::env::args().nth(1).expect("recording");
    let ev = rec::read(&std::fs::read_to_string(path).unwrap());
    let mut m = std::collections::BTreeMap::<String, (u32, u32)>::new();
    for e in ev {
        let (k, ok) = match &e {
            rec::Event::Text { text, .. } => (text.split('\n').next().unwrap().split(' ').next().unwrap().to_string(), net::decode_text(text).is_some()),
            rec::Event::Binary { bytes, .. } => (format!("bin{}", bytes[0]), net::decode_binary(bytes).is_some()),
            _ => continue,
        };
        let s = m.entry(k).or_default();
        s.0 += 1;
        if !ok { s.1 += 1; }
    }
    for (k, (n, bad)) in m { println!("{k} {n} {bad}"); }
}
