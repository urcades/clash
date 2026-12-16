//! A recorded match (`BOTS_RECORD`, game/client/tools/bots.mjs): one JSON
//! record a line, `{"t": ms, "k": kind, ...}`. Only what the replay needs
//! is read: the kinds `start`, `frame`, `socket`, `open`, `close`,
//! `error`, `msg` (`text` or `b64`), `fetch` and `sent` (`line`).

/// One recorded event.
#[derive(Debug, Clone)]
pub enum Event {
    Start { t: f64, url: String, date: f64 },
    Frame { t: f64 },
    Open { t: f64 },
    Close { t: f64 },
    Text { t: f64, text: String },
    Binary { t: f64, bytes: Vec<u8> },
    Sent { t: f64, line: String },
    Other { t: f64 },
}

impl Event {
    pub fn t(&self) -> f64 {
        match self {
            Event::Start { t, .. } | Event::Frame { t } | Event::Open { t } | Event::Close { t } | Event::Text { t, .. } | Event::Binary { t, .. } | Event::Sent { t, .. } | Event::Other { t } => *t,
        }
    }
}

/// The flat fields of one recorded line: strings and numbers.
fn fields(line: &str) -> Vec<(String, Field)> {
    let b = line.as_bytes();
    let mut i = 0;
    let mut out = Vec::new();
    let skip = |i: &mut usize| {
        while *i < b.len() && (b[*i] == b' ' || b[*i] == b',' || b[*i] == b'{' || b[*i] == b'}' || b[*i] == b':') {
            *i += 1;
        }
    };
    loop {
        skip(&mut i);
        if i >= b.len() || b[i] != b'"' {
            break;
        }
        let (key, j) = string(line, i);
        i = j;
        skip(&mut i);
        if i >= b.len() {
            break;
        }
        if b[i] == b'"' {
            let (s, j) = string(line, i);
            i = j;
            out.push((key, Field::Str(s)));
        } else {
            let start = i;
            while i < b.len() && b[i] != b',' && b[i] != b'}' {
                i += 1;
            }
            let word = &line[start..i];
            out.push((key, Field::Num(word.trim().parse().unwrap_or(f64::NAN))));
        }
    }
    out
}

enum Field {
    Str(String),
    Num(f64),
}

/// A JSON string starting at `i` (its quote): the text and the index past it.
fn string(line: &str, i: usize) -> (String, usize) {
    let b = line.as_bytes();
    let mut j = i + 1;
    let mut s = String::new();
    let mut units: Vec<u16> = Vec::new();
    let flush = |units: &mut Vec<u16>, s: &mut String| {
        if !units.is_empty() {
            s.push_str(&String::from_utf16_lossy(units));
            units.clear();
        }
    };
    while j < b.len() {
        match b[j] {
            b'"' => {
                flush(&mut units, &mut s);
                return (s, j + 1);
            }
            b'\\' => {
                let c = b[j + 1];
                j += 2;
                match c {
                    b'n' => { flush(&mut units, &mut s); s.push('\n') }
                    b't' => { flush(&mut units, &mut s); s.push('\t') }
                    b'r' => { flush(&mut units, &mut s); s.push('\r') }
                    b'b' => { flush(&mut units, &mut s); s.push('\u{8}') }
                    b'f' => { flush(&mut units, &mut s); s.push('\u{c}') }
                    b'u' => {
                        units.push(u16::from_str_radix(&line[j..j + 4], 16).unwrap_or(0xfffd));
                        j += 4;
                    }
                    c => { flush(&mut units, &mut s); s.push(c as char) }
                }
            }
            _ => {
                flush(&mut units, &mut s);
                let ch = line[j..].chars().next().unwrap();
                s.push(ch);
                j += ch.len_utf8();
            }
        }
    }
    (s, j)
}

/// Standard base64, decoded.
pub fn base64(s: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(s.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0u32);
    for c in s.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => continue,
        } as u32;
        acc = (acc << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    out
}

/// The events of a recording's text.
pub fn read(text: &str) -> Vec<Event> {
    let mut out = Vec::new();
    for line in text.lines() {
        let f = fields(line);
        let num = |k: &str| f.iter().find(|(n, _)| n == k).and_then(|(_, v)| if let Field::Num(x) = v { Some(*x) } else { None });
        let st = |k: &str| f.iter().find(|(n, _)| n == k).and_then(|(_, v)| if let Field::Str(x) = v { Some(x.clone()) } else { None });
        let t = num("t").unwrap_or(0.0);
        let e = match st("k").as_deref() {
            Some("start") => Event::Start { t, url: st("url").unwrap_or_default(), date: num("date").unwrap_or(0.0) },
            Some("frame") => Event::Frame { t },
            Some("open") => Event::Open { t },
            Some("close") => Event::Close { t },
            Some("msg") => match st("text") {
                Some(text) => Event::Text { t, text },
                None => Event::Binary { t, bytes: base64(&st("b64").unwrap_or_default()) },
            },
            Some("sent") => Event::Sent { t, line: st("line").unwrap_or_default() },
            _ => Event::Other { t },
        };
        out.push(e);
    }
    out
}
