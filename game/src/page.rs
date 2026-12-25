//! The page and its script. The client's files are embedded and joined in
//! dependency order.

use kit::http::{Response, fnv};
use std::sync::LazyLock;

const FILES: [&str; 133] = [
    // (Rust core, slice 1: first, so the place's queries find it)
    include_str!("../client/core.js"),
    include_str!("../client/place.js"),
    include_str!("../client/water.js"),
    include_str!("../client/grid.js"),
    include_str!("../client/grid-worker.js"),
    include_str!("../client/fire.js"),
    include_str!("../client/mech.js"),
    include_str!("../client/movement.js"),
    include_str!("../client/fall.js"),
    include_str!("../client/nav.js"),
    include_str!("../client/hazard.js"),
    include_str!("../client/brink.js"),
    include_str!("../client/target.js"),
    include_str!("../client/camera.js"),
    include_str!("../client/overhead.js"),
    include_str!("../client/mat.js"),
    include_str!("../client/rig.js"),
    include_str!("../client/ik.js"),
    include_str!("../client/motion.js"),
    include_str!("../client/attack.js"),
    include_str!("../client/cut.js"),
    include_str!("../client/hud.js"),
    include_str!("../client/voxels.js"),
    include_str!("../client/creature.js"),
    include_str!("../client/creature-motion.js"), // (before plans.js, which asks it for its creatures' poses)
    include_str!("../client/plans.js"),
    include_str!("../client/groom.js"),
    include_str!("../client/outfit.js"),
    include_str!("../client/pry.js"),
    include_str!("../client/weapons.js"),
    include_str!("../client/live.js"),
    include_str!("../client/chain.js"),
    include_str!("../client/flail.js"),
    include_str!("../client/hands.js"),
    include_str!("../client/rack.js"),
    include_str!("../client/stand.js"),
    include_str!("../client/sheathe.js"),
    include_str!("../client/input.js"),
    include_str!("../client/net.js"),
    include_str!("../client/room.js"),
    include_str!("../client/dm.js"),
    include_str!("../client/pieces.js"),
    include_str!("../client/ragdoll.js"),
    include_str!("../client/down.js"),
    include_str!("../client/blood.js"),
    include_str!("../client/paint.js"),
    include_str!("../client/dye.js"),
    include_str!("../client/clone.js"),
    include_str!("../client/sight.js"),
    include_str!("../client/noise.js"),
    include_str!("../client/sky.js"),
    include_str!("../client/run-weather.js"),
    include_str!("../client/firelight.js"),
    include_str!("../client/air.js"),
    include_str!("../client/rain.js"),
    include_str!("../client/storm.js"),
    include_str!("../client/snow.js"),
    include_str!("../client/gale.js"),
    include_str!("../client/fog.js"),
    include_str!("../client/cold.js"),
    include_str!("../client/debris.js"),
    include_str!("../client/vista.js"),
    include_str!("../client/tower.js"),
    include_str!("../client/board.js"),
    include_str!("../client/house.js"),
    include_str!("../client/inn.js"), // (before town.js, which steps its people)
    include_str!("../client/harm.js"),
    include_str!("../client/street-map.js"),
    include_str!("../client/street.js"),
    include_str!("../client/town.js"),
    include_str!("../client/regard.js"), // (what the town thinks of you: read by the talk)
    include_str!("../client/talk.js"),
    include_str!("../client/street-talk.js"),
    include_str!("../client/tale.js"),
    include_str!("../client/dice.js"), // (after talk, which it adds to)
    include_str!("../client/smithy.js"), // (the shops: after house, talk and tale, which they add to)
    include_str!("../client/outfitter.js"),
    include_str!("../client/healer.js"),
    include_str!("../client/buyer.js"),
    include_str!("../client/hall.js"),
    include_str!("../client/gallery.js"),
    include_str!("../client/words.js"), // (the old words: after the houses, whose people it gives a line or two)
    include_str!("../client/nerve.js"),
    include_str!("../client/lod.js"),
    include_str!("../client/panes.js"), // (the town's windows: which panes are one, for render.js)
    include_str!("../client/render.js"),
    include_str!("../client/panel.js"),
    include_str!("../client/mortal.js"),
    include_str!("../client/readout.js"),
    include_str!("../client/doll.js"),
    include_str!("../client/bar.js"),
    include_str!("../client/slots.js"),
    include_str!("../client/crouch.js"),
    include_str!("../client/wind.js"),
    include_str!("../client/stage.js"),
    include_str!("../client/belt.js"),
    include_str!("../client/bow.js"),
    include_str!("../client/throw.js"),
    include_str!("../client/grips.js"),
    include_str!("../client/gun.js"),
    include_str!("../client/handling.js"),
    include_str!("../client/lodged.js"),
    include_str!("../client/pain.js"),
    include_str!("../client/organs.js"),
    include_str!("../client/grapple.js"),
    include_str!("../client/guard.js"),
    include_str!("../client/bout.js"),
    include_str!("../client/hits.js"),
    include_str!("../client/mind.js"),
    include_str!("../client/feet.js"),
    include_str!("../client/cower.js"),
    include_str!("../client/senses.js"),
    include_str!("../client/blade.js"),
    include_str!("../client/ward.js"),
    include_str!("../client/pace.js"),
    include_str!("../client/gear.js"),
    include_str!("../client/dress.js"),
    include_str!("../client/dressing.js"),
    include_str!("../client/mend.js"),
    include_str!("../client/archer.js"),
    include_str!("../client/gunner.js"),
    include_str!("../client/thrower.js"),
    include_str!("../client/weather-mind.js"),
    include_str!("../client/respawn.js"),
    include_str!("../client/sound-events.js"),
    include_str!("../client/sound.js"),
    include_str!("../client/power.js"), // (how often and how finely to draw: before title.js, render.js's draw and main.js)
    include_str!("../client/title.js"), // (the start screen's picture: before chooser.js)
    include_str!("../client/chooser.js"),
    include_str!("../client/terminal.js"),
    include_str!("../client/menu.js"),
    include_str!("../client/growth.js"),
    include_str!("../client/main.js"),
];

fn script() -> String {
    // Both worker URLs depend on their own bundle, including code which
    // isn't on the page. A worker-only change must invalidate the page too.
    format!(
        "window.CORE_WASM = \"{}\";\nwindow.CLASH_WORKERS = {{grid:\"/grid-worker.js?h={:016x}\",place:\"/place-worker.js?h={:016x}\"}};\nwindow.CLASH_PLANS = {{guns:\"{}\"}};\n{}",
        base64(CORE_WASM), GRID_WORKER.version, PLACE_WORKER.version, guns_plan(), FILES.join("\n")
    )
}

/// (Shellshock's arena loads sooner, 2026-12-23) Where the guns-only
/// match's plan is served, told to every page so it can be fetched while a
/// body and a kit are chosen, and before the match is joined.
fn guns_plan() -> String {
    crate::place::index_of(crate::dm::GUNS_PLACE).map_or(String::new(), crate::place::plan_path)
}

/// Compresses what a joining page downloads (the script and the guns-only
/// match's plan) before anyone asks: the first to join after a start
/// waited a second for it.
pub fn warm() {
    let gz = [("accept-encoding".to_string(), "gzip".to_string())];
    let _ = kit::http::finish(game_js(), &gz);
    if let Some((path, h)) = guns_plan().split_once("?h=")
        && let Some(r) = crate::place::plan_file(path, Some(h))
    {
        let _ = kit::http::finish(r, &gz);
    }
}

/// (Rust core, slice 1) The shared core, built for the page
/// (`tools/build-core.sh` writes it from `crates/core`; `core.js` runs it).
/// It goes ahead of the script as `window.CORE_WASM`, base64.
pub const CORE_WASM: &[u8] = include_bytes!("../client/core.wasm");

/// `bytes` in base64 (standard, padded).
pub fn base64(bytes: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (u32::from(c[0]) << 16) | (u32::from(*c.get(1).unwrap_or(&0)) << 8) | u32::from(*c.get(2).unwrap_or(&0));
        for k in 0..4 {
            out.push(if k <= c.len() { char::from(A[(n >> (18 - 6 * k)) as usize & 63]) } else { '=' });
        }
    }
    out
}

/// (Faster networking) The script as it is sent: made once, without the
/// lines that are only a comment (about 40 % of what a page downloads,
/// gzipped, the first time).
static GAME: LazyLock<Script> = LazyLock::new(|| Script::new(without_comment_lines(&script())));
static GRID_WORKER: LazyLock<Script> = LazyLock::new(|| Script::worker(&WORKER_FILES));
static PLACE_WORKER: LazyLock<Script> = LazyLock::new(|| Script::worker(&PLACE_WORKER_FILES));

struct Script {
    source: String,
    version: u64,
}

impl Script {
    fn new(source: String) -> Self {
        Self { version: fnv(source.as_bytes()), source }
    }

    fn worker(files: &[&str]) -> Self {
        Self::new(format!("self.window = self;\n{}", files.join("\n")))
    }

    fn response(&self, requested: Option<&str>) -> Response {
        let hash = format!("{:016x}", self.version);
        if requested.is_some_and(|h| h != hash) {
            return Response::not_found();
        }
        let mut r = Response::file("text/javascript; charset=utf-8", self.source.as_bytes().to_vec());
        r.headers.push(("ETag", format!("\"{hash}\"")));
        r
    }
}

/// `js` without its lines that hold only a `//` comment: those that start
/// in code, so a template literal's own lines (a shader's comments) stay.
/// Strings, template literals (and the code in their `${}`), block
/// comments and regular expressions are followed to know where code is;
/// nothing else changes, not a line's own trailing comment.
pub fn without_comment_lines(js: &str) -> String {
    #[derive(Clone, Copy, PartialEq)]
    enum S {
        Code,
        Quote(u8),
        Template,
        Block,
        Regex { class: bool },
    }
    let b = js.as_bytes();
    let mut out = String::with_capacity(js.len());
    // per open `${`: the braces opened in its code since
    let mut holes: Vec<u32> = Vec::new();
    let mut state = S::Code;
    // the last character of code that isn't space, and the word it ends
    let mut prev: u8 = b'\n';
    let mut word = String::new();
    let mut line_start = 0;
    let mut i = 0;
    while i < b.len() {
        if i >= line_start {
            // (past it only when an escape ran over the line's end: no code)
            let rest = &js[line_start..];
            let end = rest.find('\n').map_or(b.len(), |n| line_start + n + 1);
            let comment = i == line_start && state == S::Code && rest.trim_start_matches([' ', '\t']).starts_with("//");
            if !comment {
                out.push_str(&js[line_start..end]);
            }
            line_start = end;
            if comment {
                i = end;
                continue;
            }
        }
        let c = b[i];
        let next = b.get(i + 1).copied().unwrap_or(0);
        match state {
            S::Code => {
                match c {
                    b'/' if next == b'/' => {
                        // a comment to the end of the line
                        while i + 1 < b.len() && b[i + 1] != b'\n' {
                            i += 1;
                        }
                    }
                    b'/' if next == b'*' => {
                        state = S::Block;
                        i += 1;
                    }
                    b'/' => {
                        const KEYWORDS: [&str; 11] = ["return", "typeof", "case", "in", "of", "new", "delete", "void", "throw", "else", "do"];
                        let regex = b"(,=:[!&|?{};+-*%<>~^\n".contains(&prev) || KEYWORDS.contains(&word.as_str());
                        if regex {
                            state = S::Regex { class: false };
                        }
                        prev = c;
                    }
                    b'\'' | b'"' => state = S::Quote(c),
                    b'`' => state = S::Template,
                    b'{' => {
                        if let Some(n) = holes.last_mut() {
                            *n += 1;
                        }
                        prev = c;
                    }
                    b'}' => {
                        match holes.last_mut() {
                            Some(0) => {
                                holes.pop();
                                state = S::Template;
                            }
                            Some(n) => *n -= 1,
                            None => {}
                        }
                        prev = c;
                    }
                    b' ' | b'\t' | b'\r' | b'\n' => {}
                    _ => prev = c,
                }
                let ident = |c: u8| c.is_ascii_alphanumeric() || c == b'_' || c == b'$';
                if ident(c) {
                    if i == 0 || !ident(b[i - 1]) {
                        word.clear();
                    }
                    word.push(c as char);
                } else if !matches!(c, b' ' | b'\t' | b'\r' | b'\n') {
                    word.clear();
                }
            }
            S::Quote(q) => match c {
                b'\\' => i += 1,
                b'\n' => state = S::Code,
                _ if c == q => {
                    state = S::Code;
                    prev = c;
                    word.clear();
                }
                _ => {}
            },
            S::Template => match c {
                b'\\' => i += 1,
                b'`' => {
                    state = S::Code;
                    prev = c;
                    word.clear();
                }
                b'$' if next == b'{' => {
                    holes.push(0);
                    state = S::Code;
                    prev = b'{';
                    word.clear();
                    i += 1;
                }
                _ => {}
            },
            S::Block => {
                if c == b'*' && next == b'/' {
                    state = S::Code;
                    i += 1;
                }
            }
            S::Regex { class } => match c {
                b'\\' => i += 1,
                b'[' => state = S::Regex { class: true },
                b']' if class => state = S::Regex { class: false },
                b'/' if !class => {
                    state = S::Code;
                    prev = b'a';
                    word.clear();
                }
                b'\n' => state = S::Code,
                _ => {}
            },
        }
        i += 1;
    }
    out
}

/// `GET /`: a full-window canvas and the script, versioned by its hash.
pub fn page() -> Response {
    let v = GAME.version;
    Response::html(format!(
        "<!doctype html>\n<html><head><meta charset=\"utf-8\"><title>Duel</title>\n\
         <meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n\
         <style>html,body{{margin:0;height:100%;overflow:hidden;background:#111}}\
         canvas{{display:block;width:100vw;height:100vh}}</style></head>\n\
         <body><canvas id=\"world\"></canvas>\n\
         <script src=\"/game.js?v={v:016x}\"></script></body></html>\n"
    ))
}

/// `GET /game.js`.
pub fn game_js() -> Response {
    GAME.response(None)
}

/// Weather, slice 1b: the grid's worker (`GET /grid-worker.js`): the
/// place's and the grid's code, and the worker's own (`grid-worker.js`;
/// the page's `Grid.remote` makes it).
const WORKER_FILES: [&str; 3] = [
    include_str!("../client/place.js"),
    include_str!("../client/grid.js"),
    include_str!("../client/grid-worker.js"),
];

/// `GET /grid-worker.js`.
pub fn grid_worker_js(version: Option<&str>) -> Response {
    GRID_WORKER.response(version)
}

/// Load in the background: the place's worker (`GET /place-worker.js`):
/// the place's code, its LOD splitter and the worker's own (`place-worker.js`; the page
/// makes it for a new place, `loadPlace` in main.js), which builds the
/// place and draws its chunks off the page's thread.
const PLACE_WORKER_FILES: [&str; 3] = [include_str!("../client/place.js"), include_str!("../client/lod.js"), include_str!("../client/place-worker.js")];

/// `GET /place-worker.js`.
pub fn place_worker_js(version: Option<&str>) -> Response {
    PLACE_WORKER.response(version)
}

/// The weapon lab, slice 2: `GET /lab`, its own page.
pub fn lab_page() -> Response {
    let v = fnv(lab_script().as_bytes());
    Response::html(format!(
        "<!doctype html>\n<html><head><meta charset=\"utf-8\"><title>Weapon lab</title>\n\
         <meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n\
         <style>html,body{{margin:0;height:100%;overflow:hidden;background:#15181d;color:#e8eaed;font:13px system-ui,sans-serif}}</style></head>\n\
         <body><script src=\"/lab.js?v={v:016x}\"></script></body></html>\n"
    ))
}

/// The lab page's own files, in order (the sound pass, slice 6: the
/// game's sound code first, so the test bench's strike is heard).
const LAB_FILES: [&str; 3] = [
    include_str!("../client/sound-events.js"),
    include_str!("../client/sound.js"),
    include_str!("../client/lab.js"),
];

fn lab_script() -> String {
    LAB_FILES.join("\n")
}

/// `GET /lab.js`.
pub fn lab_js() -> Response {
    Response::file("text/javascript; charset=utf-8", lab_script().into_bytes())
}

/// The creature lab page's own files, in order.
const CREATURES_FILES: [&str; 2] = [include_str!("../client/creature-motion.js"), include_str!("../client/creatures.js")];

fn creatures_script() -> String {
    CREATURES_FILES.join("\n")
}

/// The creature lab's page: `GET /creatures`.
pub fn creatures_page() -> Response {
    let v = fnv(creatures_script().as_bytes());
    Response::html(format!(
        "<!doctype html>\n<html><head><meta charset=\"utf-8\"><title>Creature lab</title>\n\
         <meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\"></head>\n\
         <body><script src=\"/creatures.js?v={v:016x}\"></script></body></html>\n"
    ))
}

/// `GET /creatures.js`.
pub fn creatures_js() -> Response {
    Response::file("text/javascript; charset=utf-8", creatures_script().into_bytes())
}

#[cfg(test)]
mod tests {
    use super::without_comment_lines as strip;

    #[test]
    fn worker_urls_match_the_exact_served_bytes() {
        for (name, worker) in [("place", &*super::PLACE_WORKER), ("grid", &*super::GRID_WORKER)] {
            let hash = format!("{:016x}", super::fnv(worker.source.as_bytes()));
            assert!(super::GAME.source.contains(&format!("/{name}-worker.js?h={hash}")));
            let response = worker.response(Some(&hash));
            assert_eq!(response.binary.as_deref(), Some(worker.source.as_bytes()));
            assert!(response.headers.contains(&("ETag", format!("\"{hash}\""))));
            assert!(worker.response(Some("old")).status.starts_with("404"));
        }
    }

    #[test]
    fn only_lines_that_are_a_comment_in_code_go() {
        let js = "// a\nconst a = 1; // kept\n  // b\nconst s = `x\n// in a template\n${f({ k: `\n// nested\n` })}\n// still in it\n`;\n// c\nconst r = /[`'\"]/; const d = a / 2 / 1;\n/* x\n// in a block\n*/\nconst q = 'it\\'s'; // ok\n// e\nx();\n";
        let want = "const a = 1; // kept\nconst s = `x\n// in a template\n${f({ k: `\n// nested\n` })}\n// still in it\n`;\nconst r = /[`'\"]/; const d = a / 2 / 1;\n/* x\n// in a block\n*/\nconst q = 'it\\'s'; // ok\nx();\n";
        assert_eq!(strip(js), want);
    }
}
