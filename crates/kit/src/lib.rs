//! The server plumbing the arena's game server is built on: HTTP, WebSocket
//! (with permessage-deflate) and the loop that serves them. No crates.
//!
//! It listens on `$PORT` and keeps its data under `$BOG_DATA_DIR`.

pub mod deflate;
pub mod http;
pub mod ws;

use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, OnceLock};

use http::{Request, Response};

/// This build of the server: a hash of its own executable, read once (its
/// start time if it can't be read), so it changes exactly when the code
/// built into it does. A page left open across a deploy sees a different
/// one when it reconnects, and can reload rather than read what its old
/// script doesn't know.
pub fn build() -> &'static str {
    static BUILD: OnceLock<String> = OnceLock::new();
    BUILD.get_or_init(|| {
        let bytes = std::env::current_exe().and_then(std::fs::read).unwrap_or_else(|_| {
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos()).to_le_bytes().to_vec()
        });
        let h = bytes.iter().chain(env!("CARGO_PKG_VERSION").as_bytes()).fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ *b as u64).wrapping_mul(0x0100_0000_01b3));
        format!("{h:016x}")
    })
}

/// `$BOG_DATA_DIR` on a box, `data/` on your machine: where the server
/// keeps its data, since only that directory survives a deploy. Made if
/// it's missing.
pub fn data_dir() -> std::io::Result<String> {
    let data = std::env::var("BOG_DATA_DIR").unwrap_or_else(|_| "data".into());
    std::fs::create_dir_all(&data)?;
    Ok(data)
}

/// Every interface on `$PORT` on a box, where the router reaches it;
/// loopback on PORT (default 8090) on your machine.
pub fn listen() -> std::io::Result<TcpListener> {
    let addr = match std::env::var("PORT") {
        Ok(port) if std::env::var_os("BOG_DATA_DIR").is_some() => format!("0.0.0.0:{port}"),
        port => format!("127.0.0.1:{}", port.unwrap_or_else(|_| "8090".into())),
    };
    let listener = TcpListener::bind(&addr)?;
    println!("serving on http://{addr}");
    Ok(listener)
}

/// A socket the app may take over (a WebSocket): given the connection and
/// its request, it hands the connection back if it isn't one of its own.
pub type Sockets = dyn Fn(TcpStream, &Request, &[(String, String)]) -> Option<TcpStream> + Send + Sync;

/// Serve on `listener`, a thread per connection: the app's sockets,
/// `/healthz`, and everything else from `route`, given the request and its
/// headers.
pub fn serve(
    listener: TcpListener,
    route: impl Fn(&Request, &[(String, String)]) -> Response + Send + Sync + 'static,
    sockets: Option<Box<Sockets>>,
) -> std::io::Result<()> {
    // the build's id hashes the whole executable: once, now, rather than
    // under the first page's lock
    build();
    let route = Arc::new(route);
    let sockets: Arc<Option<Box<Sockets>>> = Arc::new(sockets);
    for stream in listener.incoming() {
        let Ok(stream) = stream else { continue };
        let (route, sockets) = (route.clone(), sockets.clone());
        std::thread::spawn(move || connection(stream, &*route, sockets.as_deref()));
    }
    Ok(())
}

/// One connection: a socket held open until the viewer leaves, or one
/// request and its response.
fn connection(mut stream: TcpStream, route: &dyn Fn(&Request, &[(String, String)]) -> Response, sockets: Option<&Sockets>) {
    let Some((req, headers)) = http::read_request_with_headers(&mut stream) else { return };
    if let Some(sockets) = sockets {
        match sockets(stream, &req, &headers) {
            Some(back) => stream = back,
            None => return,
        }
    }
    let mut res = match req.path.trim_end_matches('/') {
        // what the box checks before it routes anyone here
        "/healthz" => Response::text("ok\n".into()),
        _ => route(&req, &headers),
    };
    // Personalized HTML must never be shared-cacheable.
    if res.headers.iter().any(|(k, v)| *k == "Content-Type" && v.contains("text/html")) {
        res.headers.retain(|(k, _)| *k != "Cache-Control");
        res.headers.push(("Cache-Control", "no-store".into()));
    }
    // compressed (and revalidated) here
    let res = http::finish(res, &headers);
    http::write_response(&mut stream, res);
}
