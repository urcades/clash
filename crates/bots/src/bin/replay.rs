//! A recorded match played again through the native host, as
//! game/client/tools/bots-replay.mjs plays it through the page: each frame
//! at its recorded time, each message where it came, the random numbers
//! keyed by place. Out: each line sent, after the number of the frame it
//! was sent in, one a line; compare with bots-replay.mjs's.
//!
//!   cargo run --release -p clash-bots --bin replay -- /tmp/recg.jsonl > rust.txt
//!   node game/client/tools/bots-replay.mjs /tmp/recg.jsonl > js.txt
//!   cmp rust.txt js.txt
//!
//! Options: --frames N (stop after N frames); --dump <file> (each bot's
//! state after each frame, as bots-replay.mjs --dump writes it).
use clash_bots::rec::{self, Event};
use clash_bots::{rng, Host};
use std::io::Write;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let Some(path) = args.get(1) else {
        eprintln!("usage: replay <recording> [--frames N]");
        std::process::exit(2);
    };
    let max_frames = args.iter().position(|a| a == "--frames").and_then(|i| args.get(i + 1)).and_then(|v| v.parse::<u64>().ok()).unwrap_or(u64::MAX);
    let mut dump = args.iter().position(|a| a == "--dump").and_then(|i| args.get(i + 1)).map(|p| std::io::BufWriter::new(std::fs::File::create(p).expect("the dump file")));
    let text = std::fs::read_to_string(path).expect("the recording");
    let events = rec::read(&text);
    let guns = events.iter().any(|e| matches!(e, Event::Start { url, .. } if url.contains("&guns")));
    let mut host = Host::new(guns, Box::new(rng::Keyed::default()));
    let think_to = args.iter().position(|a| a == "--think").and_then(|i| args.get(i + 1)).cloned();
    if think_to.is_some() {
        host.world.think_log = Some(vec![]);
    }
    let (mut frames, mut sent, mut clock) = (0u64, 0usize, 0.0f64);
    let cpu = std::time::Instant::now();
    let mut out = std::io::BufWriter::new(std::io::stdout().lock());
    for e in &events {
        if frames >= max_frames {
            break;
        }
        if e.t() > clock {
            clock = e.t();
        }
        host.advance(clock);
        match e {
            Event::Frame { .. } => {
                frames += 1;
                host.world.frame_no = frames;
                host.frame(clock);
                if let Some(d) = dump.as_mut() {
                    writeln!(d, "{}", host.world.dump(frames)).unwrap();
                }
            }
            Event::Open { .. } => host.opened(clock),
            Event::Close { .. } => host.closed(clock),
            Event::Text { text, .. } => host.text(clock, text),
            Event::Binary { bytes, .. } => host.binary(clock, bytes),
            _ => {}
        }
        for line in host.take_lines() {
            sent += 1;
            writeln!(out, "{frames} {line}").unwrap();
        }
    }
    out.flush().unwrap();
    if let Some(d) = dump.as_mut() {
        d.flush().unwrap();
    }
    if let (Some(p), Some(log)) = (think_to, host.world.think_log.as_ref()) {
        std::fs::write(p, log.join("\n") + "\n").expect("the think file");
    }
    eprintln!("replayed {frames} frames, {sent} lines sent; {:.1} s", cpu.elapsed().as_secs_f64());
}
