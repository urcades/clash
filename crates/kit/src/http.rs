//! Just enough HTTP/1.1 for server-rendered pages and HTML form posts.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;

pub struct Request {
    pub method: String,
    /// Path without the query string, e.g. `/arena`.
    pub path: String,
    /// Decoded query-string pairs.
    pub query: Vec<(String, String)>,
    /// Decoded `application/x-www-form-urlencoded` body pairs.
    pub form: Vec<(String, String)>,
}

impl Request {
    /// The first value named `key`, from the form body or the query string.
    pub fn param(&self, key: &str) -> Option<&str> {
        self.form
            .iter()
            .chain(&self.query)
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.as_str())
    }

}

pub struct Response {
    pub status: &'static str,
    pub headers: Vec<(&'static str, String)>,
    pub body: String,
    /// A non-text body (fonts, say); sent instead of `body` when present.
    pub binary: Option<Vec<u8>>,
}

impl Response {
    pub fn html(body: String) -> Self {
        Response {
            status: "200 OK",
            headers: vec![("Content-Type", "text/html; charset=utf-8".into())],
            body,
            binary: None,
        }
    }

    pub fn text(body: String) -> Self {
        Response {
            status: "200 OK",
            headers: vec![("Content-Type", "text/plain; charset=utf-8".into())],
            body,
            binary: None,
        }
    }

    /// A static file, cached by the browser for a day.
    pub fn file(content_type: &str, bytes: Vec<u8>) -> Self {
        Response {
            status: "200 OK",
            headers: vec![
                ("Content-Type", content_type.into()),
                ("Cache-Control", "max-age=86400".into()),
            ],
            body: String::new(),
            binary: Some(bytes),
        }
    }

    /// 303 See Other: the post/redirect/get step after every form post.
    pub fn redirect(location: impl Into<String>) -> Self {
        Response {
            status: "303 See Other",
            headers: vec![("Location", location.into())],
            body: String::new(),
            binary: None,
        }
    }

    pub fn not_found() -> Self {
        Response { status: "404 Not Found", ..Response::text("Not found\n".into()) }
    }
}

/// The largest body any request may carry: far more than any form post needs.
pub const MAX_BODY: usize = 200 * 1024;

/// Read one request. A body over `MAX_BODY` is refused from its
/// `Content-Length` alone, before any of it is read: the connection gets
/// a 413 and `None`.
#[cfg(test)]
pub fn read_request(stream: &mut TcpStream) -> Option<Request> {
    read_request_with_headers(stream).map(|(req, _)| req)
}

/// [`read_request`], with every header as sent (name, trimmed value), for
/// the rare route that needs more than the ones `Request` keeps (a
/// WebSocket's upgrade).
pub fn read_request_with_headers(stream: &mut TcpStream) -> Option<(Request, Vec<(String, String)>)> {
    let mut reader = BufReader::new(&mut *stream);
    let mut line = String::new();
    reader.read_line(&mut line).ok()?;
    let mut parts = line.split_whitespace();
    let method = parts.next()?.to_string();
    let target = parts.next()?.to_string();

    let mut length = 0;
    let mut headers = Vec::new();
    loop {
        let mut header = String::new();
        if reader.read_line(&mut header).ok()? == 0 || header.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = header.split_once(':') {
            headers.push((name.trim().to_string(), value.trim().to_string()));
            if name.eq_ignore_ascii_case("content-length") {
                length = value.trim().parse().ok()?;
            }
        }
    }
    if length > MAX_BODY {
        drop(reader);
        let mut res = Response::text(format!("Too large: at most {MAX_BODY} bytes"));
        res.status = "413 Content Too Large";
        write_response(stream, res);
        return None;
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).ok()?;

    let (path, query) = target.split_once('?').unwrap_or((&target, ""));
    let form = decode_pairs(&String::from_utf8_lossy(&body));
    let req = Request { method, path: path.to_string(), query: decode_pairs(query), form };
    Some((req, headers))
}

pub fn write_response(stream: &mut TcpStream, res: Response) {
    let body = res.binary.unwrap_or_else(|| res.body.into_bytes());
    let mut head = format!("HTTP/1.1 {}\r\nContent-Length: {}\r\nConnection: close\r\n", res.status, body.len());
    for (name, value) in res.headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes()).and_then(|()| stream.write_all(&body));
}

/// FNV-1a over `bytes`: an entity tag's worth of hash.
pub fn fnv(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ *b as u64).wrapping_mul(0x0100_0000_01b3))
}

fn header<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
}

/// The last word on a response, for the request whose `headers` these
/// are: a cacheable one (it says `Cache-Control`) gets an `ETag` of its
/// body, and a `304 Not Modified` if the browser already has it; a text
/// body over a kilobyte is gzipped if the browser takes it (`deflate`),
/// a static one only once.
pub fn finish(mut res: Response, headers: &[(String, String)]) -> Response {
    let has = |res: &Response, name: &str| res.headers.iter().any(|(k, _)| k.eq_ignore_ascii_case(name));
    let ok = res.status.starts_with("200");
    let private = res.headers.iter().any(|(k,v)| k.eq_ignore_ascii_case("Cache-Control") && v.contains("no-store"));
    if private { res.headers.retain(|(k,_)| !k.eq_ignore_ascii_case("ETag")); }
    let cacheable = ok && has(&res, "Cache-Control") && !private;
    let mut tag = res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("ETag")).map(|(_, v)| v.clone());
    if cacheable && tag.is_none() {
        let t = format!("\"{:016x}\"", fnv(res.binary.as_deref().unwrap_or(res.body.as_bytes())));
        res.headers.push(("ETag", t.clone()));
        tag = Some(t);
    }
    if let (Some(t), Some(have)) = (&tag, header(headers, "if-none-match"))
        && ok
        && have.split(',').any(|h| h.trim().trim_start_matches("W/") == t)
    {
        let keep: Vec<(&'static str, String)> = res.headers.into_iter().filter(|(k, _)| ["ETag", "Cache-Control", "Vary"].contains(k)).collect();
        return Response { status: "304 Not Modified", headers: keep, body: String::new(), binary: None };
    }
    let kind = res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("Content-Type")).map_or("", |(_, v)| v.as_str());
    let text = ["text/", "javascript", "json", "svg", "xml"].iter().any(|k| kind.contains(k));
    let len = res.binary.as_ref().map_or(res.body.len(), Vec::len);
    if !ok || !text || len < 1024 || has(&res, "Content-Encoding") {
        return res;
    }
    res.headers.push(("Vary", "Accept-Encoding".into()));
    if !crate::deflate::accepts_gzip(headers) {
        return res;
    }
    let body = res.binary.take().unwrap_or_else(|| std::mem::take(&mut res.body).into_bytes());
    // a static body, by its tag, is compressed once
    static ZIPPED: std::sync::Mutex<Vec<(String, std::sync::Arc<Vec<u8>>)>> = std::sync::Mutex::new(Vec::new());
    let zipped = match &tag {
        Some(t) => {
            let found = ZIPPED.lock().unwrap().iter().find(|(k, _)| k == t).map(|(_, z)| z.clone());
            found.unwrap_or_else(|| {
                let z = std::sync::Arc::new(crate::deflate::gzip(&body));
                let mut all = ZIPPED.lock().unwrap();
                if all.len() >= 32 {
                    all.remove(0);
                }
                all.push((t.clone(), z.clone()));
                z
            })
        }
        None => std::sync::Arc::new(crate::deflate::gzip(&body)),
    };
    res.headers.push(("Content-Encoding", "gzip".into()));
    res.binary = Some(zipped.as_ref().clone());
    res
}

fn decode_pairs(s: &str) -> Vec<(String, String)> {
    s.split('&')
        .filter(|p| !p.is_empty())
        .map(|p| {
            let (k, v) = p.split_once('=').unwrap_or((p, ""));
            (decode(k), decode(v))
        })
        .collect()
}

fn decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
                match hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                    Some(b) => {
                        out.push(b);
                        i += 2;
                    }
                    None => out.push(b'%'),
                }
            }
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Escape text for HTML element content and attribute values.
pub fn esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::time::Duration;

    /// Send `raw` to a fresh connection and read it as a request on the
    /// other end; returns the request and whatever the client heard back.
    fn exchange(raw: &[u8]) -> (Option<Request>, String) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        client.write_all(raw).unwrap();
        let (mut server, _) = listener.accept().unwrap();
        // Were the body read, this would time out rather than hang.
        server.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let req = read_request(&mut server);
        drop(server);
        let mut heard = String::new();
        let _ = client.read_to_string(&mut heard);
        (req, heard)
    }

    #[test]
    fn responses_are_gzipped_when_taken_and_static_ones_revalidate() {
        let h = |pairs: &[(&str, &str)]| pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect::<Vec<_>>();
        let text = "1 2 3 4 5\n".repeat(500);
        // a page's text, gzipped for a browser that takes it
        let res = finish(Response::text(text.clone()), &h(&[("Accept-Encoding", "gzip, br")]));
        assert!(res.headers.contains(&("Content-Encoding", "gzip".into())) && res.headers.contains(&("Vary", "Accept-Encoding".into())));
        let z = res.binary.unwrap();
        assert!(z.len() * 10 < text.len());
        assert_eq!(crate::deflate::inflate(&z[10..z.len() - 8], 1 << 20).unwrap(), text.as_bytes());
        // not for one that doesn't, nor a short one, nor a font
        let res = finish(Response::text(text.clone()), &h(&[]));
        assert!(res.binary.is_none() && res.body == text && !res.headers.iter().any(|(k, _)| *k == "Content-Encoding"));
        assert!(finish(Response::text("short".into()), &h(&[("Accept-Encoding", "gzip")])).binary.is_none());
        assert_eq!(finish(Response::file("font/woff2", vec![7; 5000]), &h(&[("Accept-Encoding", "gzip")])).binary.unwrap(), vec![7; 5000]);
        // a static file has a tag, and the browser holding it hears 304
        let css = || Response { status: "200 OK", headers: vec![("Content-Type", "text/css".into()), ("Cache-Control", "no-cache".into())], body: text.clone(), binary: None };
        let first = finish(css(), &h(&[("Accept-Encoding", "gzip")]));
        let tag = first.headers.iter().find(|(k, _)| *k == "ETag").unwrap().1.clone();
        let again = finish(css(), &h(&[("If-None-Match", &tag)]));
        assert_eq!((again.status, again.body.as_str(), again.binary.is_none()), ("304 Not Modified", "", true));
        let changed = Response { body: format!("{text}!"), ..css() };
        assert!(finish(changed, &h(&[("If-None-Match", &tag)])).status.starts_with("200"), "a new body, a new tag");
        // compressed once: the same bytes again
        let second = finish(css(), &h(&[("Accept-Encoding", "gzip")]));
        assert_eq!(second.binary, first.binary);
    }

    #[test]
    fn bodies_over_the_cap_are_refused_unread() {
        // Claims ten megabytes, sends none of them.
        let (req, heard) = exchange(b"POST /x HTTP/1.1\r\nContent-Length: 10000000\r\n\r\n");
        assert!(req.is_none());
        assert!(heard.starts_with("HTTP/1.1 413 Content Too Large\r\n"), "{heard}");
        let (req, heard) = exchange(format!("POST /x HTTP/1.1\r\nContent-Length: {}\r\n\r\n", MAX_BODY + 1).as_bytes());
        assert!(req.is_none() && heard.contains(" 413 "));
    }

    #[test]
    fn forms_and_queries_decode() {
        let req = exchange(b"POST /hit?name=a%20b HTTP/1.1\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: 3\r\n\r\np=7").0.unwrap();
        assert_eq!((req.path.as_str(), req.param("name"), req.param("p")), ("/hit", Some("a b"), Some("7")));
    }
}
