use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};

use kit::http::{Request, Response};
use kit::ws::{self, Message, Socket};

/// Serve `route` (and `sockets`) on a loopback port of its own.
fn start(
    route: impl Fn(&Request, &[(String, String)]) -> Response + Send + Sync + 'static,
    sockets: Option<Box<kit::Sockets>>,
) -> SocketAddr {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    std::thread::spawn(move || kit::serve(listener, route, sockets));
    addr
}

/// One GET, read to the end: (status line, body).
fn get(addr: SocketAddr, path: &str) -> (String, String) {
    let mut s = TcpStream::connect(addr).unwrap();
    write!(s, "GET {path} HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
    let mut heard = String::new();
    s.read_to_string(&mut heard).unwrap();
    let (head, body) = heard.split_once("\r\n\r\n").unwrap();
    (head.lines().next().unwrap().to_string(), body.to_string())
}

fn app(req: &Request, _: &[(String, String)]) -> Response {
    match req.path.as_str() {
        "/x" => Response::text("hi".into()),
        _ => Response::not_found(),
    }
}

#[test]
fn healthz_answers_ok() {
    let addr = start(app, None);
    let (status, body) = get(addr, "/healthz");
    assert_eq!(status, "HTTP/1.1 200 OK");
    assert_eq!(body, "ok\n");
}

#[test]
fn routes_reach_the_app() {
    let addr = start(app, None);
    assert_eq!(get(addr, "/x"), ("HTTP/1.1 200 OK".into(), "hi".into()));
    assert!(get(addr, "/nowhere").0.contains(" 404 "));
}

#[test]
fn socket_round_trip() {
    let sockets: Box<kit::Sockets> = Box::new(|stream, req, headers| {
        if req.path != "/ws" {
            return Some(stream);
        }
        let offer = ws::wants(headers)?;
        let mut sock = Socket::accept(stream, &offer).ok()?;
        std::thread::spawn(move || {
            let out = sock.outbox();
            while let Some(msg) = sock.recv() {
                if let Message::Text(t) = msg {
                    out.text(&t);
                }
            }
        });
        None
    });
    let addr = start(app, Some(sockets));

    let mut c = TcpStream::connect(addr).unwrap();
    write!(
        c,
        "GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
         Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"
    )
    .unwrap();
    // the handshake's reply, up to its blank line
    let mut head = Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        let mut b = [0u8];
        c.read_exact(&mut b).unwrap();
        head.push(b[0]);
    }
    let head = String::from_utf8(head).unwrap();
    assert!(head.starts_with("HTTP/1.1 101"), "{head}");
    assert!(head.contains("s3pPLMBiTxaQ9kYGzzhZRbK+xOo="), "{head}");

    // a masked text frame, `ping`
    let mask = [1u8, 2, 3, 4];
    let mut frame = vec![0x81, 0x80 | 4];
    frame.extend(mask);
    frame.extend(b"ping".iter().enumerate().map(|(i, b)| b ^ mask[i % 4]));
    c.write_all(&frame).unwrap();
    // echoed back, unmasked
    let mut back = [0u8; 6];
    c.read_exact(&mut back).unwrap();
    assert_eq!(&back, b"\x81\x04ping");
}
