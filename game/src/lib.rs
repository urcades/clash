//! The arena's game server: a fold3 database of voxel bodies and tuning,
//! served to browsers over one WebSocket each.

pub mod anatomy;
pub mod arenas;
pub mod armour;
pub mod arms;
pub mod bandage;
pub mod blood;
pub mod bodies;
pub mod breaks;
pub mod build;
pub mod caps;
pub mod clash;
pub mod creature;
pub mod damage;
pub mod down;
pub mod fall;
pub mod force;
pub mod growth;
pub mod guard;
pub mod harms;
pub mod items;
pub mod live;
pub mod matter;
pub mod mech;
pub mod lodged;
pub mod page;
pub mod organs;
pub mod pain;
pub mod place;
pub mod paint;
pub mod parry;
pub mod pose;
pub mod rack;
pub mod rate;
pub mod respawn;
pub mod rig;
pub mod schema;
pub mod sculpt;
pub mod session;
pub mod stomp;
pub mod stone;
pub mod sever;
pub mod shot;
pub mod strap;
pub mod strike;
pub mod throw;
pub mod tuning;
pub mod voxels;
pub mod water;
pub mod fire;
pub mod gun;
pub mod wear;
pub mod wield;
pub mod wire;
pub mod wounds;

use std::sync::Arc;

use fold3::schema::Db;
use kit::http::{Request, Response};

use schema::Arena;

pub type Route = Box<dyn Fn(&Request, &[(String, String)]) -> Response + Send + Sync>;

/// The HTTP routes and the WebSocket hook for one database, shared by
/// every page (the tests' server; the server itself gives each page its
/// own arena, `arenas_app`).
pub fn app(db: Arc<Db<Arena>>) -> (Route, Box<kit::Sockets>) {
    let export_db = db.clone();
    let route: Route = Box::new(move |req, _| match req.path.as_str() {
        "/" => page::page(),
        "/game.js" => page::game_js(),
        path => match body_id(path) {
            Some(id) => export(&export_db, id),
            None => Response::not_found(),
        },
    });
    let sockets: Box<kit::Sockets> = Box::new(move |stream, req, headers| {
        if req.path != "/ws" {
            return Some(stream);
        }
        let Some(offer) = kit::ws::wants(headers) else {
            return Some(stream);
        };
        session::run(db.clone(), stream, &offer);
        None
    });
    (route, sockets)
}

/// The HTTP routes and the WebSocket hook for each page's own arena (the
/// server's): `/ws?arena=<id>` plays in arena `id`, made the first time,
/// and `/body/<n>.json?arena=<id>` exports a body from it.
pub fn arenas_app(arenas: Arc<arenas::Arenas>) -> (Route, Box<kit::Sockets>) {
    let export_arenas = arenas.clone();
    let route: Route = Box::new(move |req, _| match req.path.as_str() {
        "/" => page::page(),
        "/game.js" => page::game_js(),
        path => match body_id(path) {
            Some(id) => match export_arenas.visit(req.param("arena").unwrap_or("")) {
                Ok(lease) => export(lease.db(), id),
                Err(arenas::Refused::Missing) => Response::not_found(),
                Err(why @ arenas::Refused::BadId) => Response {
                    status: "400 Bad Request",
                    ..Response::text(format!("name the page's arena, as ?arena=<id>: {why}\n"))
                },
                Err(why) => Response {
                    status: "503 Service Unavailable",
                    ..Response::text(format!("{why}\n"))
                },
            },
            None => Response::not_found(),
        },
    });
    let sockets: Box<kit::Sockets> = Box::new(move |mut stream, req, headers| {
        if req.path != "/ws" {
            return Some(stream);
        }
        let Some(offer) = kit::ws::wants(headers) else {
            return Some(stream);
        };
        match arenas.enter(req.param("arena").unwrap_or("")) {
            // the lease is held until the socket closes
            Ok(lease) => session::run(lease.db().clone(), stream, &offer),
            // an id no page of ours sends: refused before the socket opens
            Err(why @ arenas::Refused::BadId) => {
                let res = Response { status: "400 Bad Request", ..Response::text(format!("{why}\n")) };
                kit::http::write_response(&mut stream, kit::http::finish(res, headers));
            }
            // the page shows it, and tries again a second later
            Err(why) => {
                if let Ok(sock) = kit::ws::Socket::accept(stream, &offer) {
                    let out = sock.outbox();
                    out.text(&format!("error\n{why}"));
                    // 1013: try again later
                    out.send(&kit::ws::Frame::Close(Some(1013)));
                }
            }
        }
        None
    });
    (route, sockets)
}

/// The body a `/body/<n>.json` path names.
fn body_id(path: &str) -> Option<schema::BodyId> {
    path.strip_prefix("/body/").and_then(|p| p.strip_suffix(".json")).and_then(|id| id.parse().ok())
}

/// Body `id`'s paper-doll document.
fn export(db: &Db<Arena>, id: schema::BodyId) -> Response {
    match bodies::export(db, id) {
        Ok(Some(doc)) => Response {
            headers: vec![("Content-Type", "application/json".into())],
            ..Response::text(doc.to_string())
        },
        Ok(None) => Response::not_found(),
        Err(e) => Response {
            status: "500 Internal Server Error",
            ..Response::text(format!("could not export body {id}: {e}\n"))
        },
    }
}
