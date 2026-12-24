//! Reads a creature file, sculpts it, and says what is wrong with it.
//!   cargo run --release -p duel --example creature -- game/models/creatures/hydra.txt [out.json]
//! `--man out.json` writes the default man, to stand beside one for size.
use duel::creature_lab as lab;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let Some(file) = a.first() else {
        eprintln!("creature <file.txt> [out.json]");
        std::process::exit(2);
    };
    if file == "--man" {
        std::fs::write(&a[1], lab::man_json()).expect("written");
        return;
    }
    let text = std::fs::read_to_string(file).unwrap_or_else(|e| panic!("{file}: {e}"));
    let made = lab::parse(&text).and_then(|c| lab::build(&c).map(|b| (c, b)));
    let (c, b) = made.unwrap_or_else(|e| {
        println!("REFUSED {e}");
        std::process::exit(1);
    });
    // (a thing to hold has no brain and does not stand)
    let k = if file.contains("/held/") { lab::Check::default() } else { lab::check(&c, &b) };
    k.facts.iter().for_each(|f| println!("  {f}"));
    k.wrong.iter().for_each(|f| println!("WRONG {f}"));
    println!("{}: {}", c.name, if k.wrong.is_empty() { "sound".into() } else { format!("{} to mend", k.wrong.len()) });
    if let Some(out) = a.get(1) {
        std::fs::write(out, lab::json(&c, &b, &k).to_string()).expect("written");
    }
    if !k.wrong.is_empty() {
        std::process::exit(1);
    }
}
