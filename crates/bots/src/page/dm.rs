//! Dm (game/client/dm.js): the deathmatch's words, as far as the host
//! needs them. Line for line.

/// The lines whose second word is the body that acts.
pub const BODY_FIRST: &[&str] = &[
    "chill", "reload", "windup", "nock", "letdown", "fetch", "stance", "fall", "fallcheck", "swap", "put", "stow", "draw", "guard", "grip", "stone", "wrap", "wrap-done", "wrap-stop", "pull", "pull-done", "pull-stop", "pull-from", "strip", "strip-done", "strip-stop", "wear", "wear-done", "wear-stop", "belt", "unbelt", "hang", "unhang", "hone", "mend", "gear", "pack", "unpack", "wet", "heat", "light", "use", "plate", "pick", "rolls", "clotting", "pain", "surge", "grit", "retch", "suffocate", "undead", "kind", "figures", "grow", "obsidian", "suit", "don", "loose", "fire", "throw",
];
const BLOWS: [&str; 6] = ["strike", "live", "fstrike", "flive", "poise", "dm-at"];

/// A line worded for body 1 said for body `id`.
pub fn mine(line: &str, id: i64) -> String {
    if id == 1 {
        return line.to_string();
    }
    let mut w: Vec<&str> = line.split(' ').collect();
    if !BODY_FIRST.contains(&w[0]) {
        return line.to_string();
    }
    if w[0] == "grip" && w.len() == 2 {
        return format!("grip {id} {}", w[1]);
    }
    if w.get(1) != Some(&"1") {
        return line.to_string();
    }
    let s = id.to_string();
    w[1] = &s;
    w.join(" ")
}

/// The body line `line` names, or None.
pub fn body_of(line: &str) -> Option<i64> {
    let w: Vec<&str> = line.split(' ').collect();
    if !BODY_FIRST.contains(&w[0]) && !BLOWS.contains(&w[0]) {
        return None;
    }
    // Number(w[1]): an integer (" " and "" are 0; undefined NaN)
    let t = w.get(1)?.trim();
    if t.is_empty() {
        return Some(0);
    }
    let v: f64 = t.parse().ok()?;
    (v.is_finite() && v.fract() == 0.0).then_some(v as i64)
}

/// Whether the host says `line`.
pub fn host_line(line: &str, bots: &std::collections::HashSet<i64>, driving: Option<i64>) -> bool {
    match body_of(line) {
        None => true,
        Some(b) => bots.contains(&b) && driving.is_none_or(|d| d == b),
    }
}
