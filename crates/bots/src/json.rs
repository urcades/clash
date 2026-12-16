//! JSON.parse into a page record ([`Val`]): objects keep their keys in the
//! order JavaScript gives them (integer-like keys first, ascending, then
//! the rest as written), numbers as f64.

use clash_core::val::{Sym, Val};

pub fn parse(text: &str) -> Option<Val> {
    let b = text.as_bytes();
    let mut i = 0;
    let v = value(text, b, &mut i)?;
    ws(b, &mut i);
    if i == b.len() { Some(v) } else { None }
}

fn ws(b: &[u8], i: &mut usize) {
    while *i < b.len() && matches!(b[*i], b' ' | b'\n' | b'\r' | b'\t') {
        *i += 1;
    }
}

fn index_key(k: &str) -> Option<u32> {
    if k == "0" {
        return Some(0);
    }
    if k.is_empty() || k.starts_with('0') || !k.bytes().all(|c| c.is_ascii_digit()) || k.len() > 10 {
        return None;
    }
    k.parse::<u64>().ok().filter(|&n| n < 4294967295).map(|n| n as u32)
}

fn value(t: &str, b: &[u8], i: &mut usize) -> Option<Val> {
    ws(b, i);
    match *b.get(*i)? {
        b'{' => {
            *i += 1;
            let mut kv: Vec<(String, Val)> = Vec::new();
            ws(b, i);
            if b.get(*i) == Some(&b'}') {
                *i += 1;
                return Some(Val::Obj(Vec::new()));
            }
            loop {
                ws(b, i);
                let k = string(t, b, i)?;
                ws(b, i);
                if b.get(*i) != Some(&b':') {
                    return None;
                }
                *i += 1;
                let v = value(t, b, i)?;
                if let Some(slot) = kv.iter_mut().find(|(kk, _)| *kk == k) {
                    slot.1 = v;
                } else {
                    kv.push((k, v));
                }
                ws(b, i);
                match b.get(*i)? {
                    b',' => *i += 1,
                    b'}' => {
                        *i += 1;
                        break;
                    }
                    _ => return None,
                }
            }
            // (JavaScript's own key order: array indices first, ascending)
            let (mut idx, rest): (Vec<_>, Vec<_>) = kv.into_iter().partition(|(k, _)| index_key(k).is_some());
            idx.sort_by_key(|(k, _)| index_key(k).unwrap());
            Some(Val::Obj(idx.into_iter().chain(rest).map(|(k, v)| (Sym::of(&k), v)).collect()))
        }
        b'[' => {
            *i += 1;
            let mut a = Vec::new();
            ws(b, i);
            if b.get(*i) == Some(&b']') {
                *i += 1;
                return Some(Val::Arr(a));
            }
            loop {
                a.push(value(t, b, i)?);
                ws(b, i);
                match b.get(*i)? {
                    b',' => *i += 1,
                    b']' => {
                        *i += 1;
                        break;
                    }
                    _ => return None,
                }
            }
            Some(Val::Arr(a))
        }
        b'"' => Some(Val::Str(Sym::of(&string(t, b, i)?))),
        b't' if t[*i..].starts_with("true") => {
            *i += 4;
            Some(Val::Bool(true))
        }
        b'f' if t[*i..].starts_with("false") => {
            *i += 5;
            Some(Val::Bool(false))
        }
        b'n' if t[*i..].starts_with("null") => {
            *i += 4;
            Some(Val::Null)
        }
        _ => {
            let s = *i;
            while *i < b.len() && matches!(b[*i], b'-' | b'+' | b'.' | b'e' | b'E' | b'0'..=b'9') {
                *i += 1;
            }
            t[s..*i].parse::<f64>().ok().map(Val::Num)
        }
    }
}

fn string(t: &str, b: &[u8], i: &mut usize) -> Option<String> {
    if b.get(*i) != Some(&b'"') {
        return None;
    }
    *i += 1;
    let mut s = String::new();
    let mut units: Vec<u16> = Vec::new();
    loop {
        let c = *b.get(*i)?;
        if c == b'\\' {
            let e = *b.get(*i + 1)?;
            *i += 2;
            if e == b'u' {
                units.push(u16::from_str_radix(t.get(*i..*i + 4)?, 16).ok()?);
                *i += 4;
                continue;
            }
            if !units.is_empty() {
                s.push_str(&String::from_utf16_lossy(&units));
                units.clear();
            }
            s.push(match e {
                b'n' => '\n',
                b't' => '\t',
                b'r' => '\r',
                b'b' => '\u{8}',
                b'f' => '\u{c}',
                c => c as char,
            });
            continue;
        }
        if !units.is_empty() {
            s.push_str(&String::from_utf16_lossy(&units));
            units.clear();
        }
        if c == b'"' {
            *i += 1;
            return Some(s);
        }
        let ch = t[*i..].chars().next()?;
        s.push(ch);
        *i += ch.len_utf8();
    }
}

/// A number as bots-replay's `r6` writes it: 12 significant digits;
/// a non-finite one as its name, a string.
pub fn r6(v: f64) -> String {
    if v.is_finite() {
        clash_core::js::show(format!("{:.11e}", v).parse::<f64>().unwrap_or(v))
    } else {
        format!("\"{}\"", clash_core::js::show(v))
    }
}

fn quote(s: &str, out: &mut String) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

/// JSON.stringify(v) with numbers as `r6` (undefined: left out of a
/// record, null in a list).
pub fn stringify(v: &Val) -> String {
    let mut out = String::new();
    write(v, &mut out);
    out
}
fn write(v: &Val, out: &mut String) {
    match v.inner() {
        Val::Undef | Val::Null => out.push_str("null"),
        Val::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Val::Num(n) => out.push_str(&r6(*n)),
        Val::Str(s) => quote(s.as_str(), out),
        Val::Arr(a) => {
            out.push('[');
            for (i, x) in a.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write(x, out);
            }
            out.push(']');
        }
        Val::Obj(kv) => {
            out.push('{');
            let mut first = true;
            for (k, x) in kv {
                if x.is_undef() {
                    continue;
                }
                if !first {
                    out.push(',');
                }
                first = false;
                quote(k.as_str(), out);
                out.push(':');
                write(x, out);
            }
            out.push('}');
        }
        _ => out.push_str("null"),
    }
}
