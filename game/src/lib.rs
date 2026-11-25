//! The arena's game server: a fold3 database of voxel bodies and tuning,
//! served to browsers over one WebSocket each.

pub mod anatomy;
pub mod armour;
pub mod arms;
pub mod bandage;
pub mod blood;
pub mod bodies;
pub mod breaks;
pub mod build;
pub mod caps;
pub mod clash;
pub mod damage;
pub mod force;
pub mod growth;
pub mod guard;
pub mod items;
pub mod live;
pub mod page;
pub mod organs;
pub mod pain;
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
pub mod stone;
pub mod sever;
pub mod strike;
pub mod tuning;
pub mod voxels;
pub mod wear;
pub mod wield;
pub mod wire;
pub mod wounds;

use std::sync::Arc;

use fold3::schema::Db;
use kit::http::{Request, Response};

use schema::Arena;

pub type Route = Box<dyn Fn(&Request, &[(String, String)]) -> Response + Send + Sync>;

/// The HTTP routes and the WebSocket hook for a database.
pub fn app(db: Arc<Db<Arena>>) -> (Route, Box<kit::Sockets>) {
    let export_db = db.clone();
    let route: Route = Box::new(move |req, _| match req.path.as_str() {
        "/" => page::page(),
        "/game.js" => page::game_js(),
        path => match path
            .strip_prefix("/body/")
            .and_then(|p| p.strip_suffix(".json"))
            .and_then(|id| id.parse().ok())
        {
            Some(id) => match bodies::export(&export_db, id) {
                Ok(Some(doc)) => Response {
                    headers: vec![("Content-Type", "application/json".into())],
                    ..Response::text(doc.to_string())
                },
                Ok(None) => Response::not_found(),
                Err(e) => Response {
                    status: "500 Internal Server Error",
                    ..Response::text(format!("could not export body {id}: {e}\n"))
                },
            },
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
