//! The arena's game server: a fold3 database of voxel bodies and tuning,
//! served to browsers over one WebSocket each.

pub mod anatomy;
pub mod arenas;
pub mod armour;
pub mod arms;
pub mod bandage;
pub mod givein;
pub mod grenade;
pub mod benchstat;
pub mod blood;
pub mod blowlog;
pub mod board;
pub mod bodies;
pub mod broken;
pub mod breaks;
pub mod build;
pub mod caps;
pub mod clash;
pub mod cords;
pub mod cold;
pub mod creature;
pub mod creature_lab;
pub mod damage;
pub mod dog;
pub mod bots;
pub mod native_bots;
pub mod dm;
pub mod down;
pub mod fall;
pub mod falls;
pub mod fighters;
pub mod flail;
pub mod force;
pub mod forge;
pub mod gallery;
pub mod gear;
pub mod grid;
pub mod growth;
pub mod heat;
pub mod guard;
pub mod harms;
pub mod hone;
pub mod items;
pub mod kits;
pub mod lab;
pub mod live;
pub mod matter;
pub mod meadow;
pub mod mech;
pub mod motion;
pub mod lodged;
pub mod page;
pub mod organs;
pub mod grapple;
pub mod outfits;
pub mod pain;
pub mod ladder;
pub mod place;
pub mod plan;
pub mod push;
pub mod paint;
pub mod parry;
pub mod pose;
pub mod rack;
pub mod rate;
pub mod respawn;
#[cfg(test)]
mod samecheck;
pub mod rig;
pub mod schema;
pub mod sculpt;
pub mod session;
pub(crate) mod feeds;
pub mod stomp;
pub mod bite;
pub mod maul;
pub mod stone;
pub mod sever;
pub mod shot;
pub mod strap;
pub mod strew;
pub mod strike;
pub mod fxhash;
pub mod throw;
pub mod tuning;
pub mod voxels;
pub mod water;
pub mod weather;
pub mod fire;
pub mod gun;
pub mod blast;
pub mod hurl;
pub mod warmth;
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
    let route: Route = Box::new(move |req, _| {
        // (the weapon lab, slice 2: its page and what it asks of the server)
        if let Some(r) = lab_route(req) {
            return r;
        }
        match req.path.as_str() {
        "/" => page::page(),
        "/game.js" => page::game_js(),
        "/grid-worker.js" => page::grid_worker_js(req.param("h")),
        "/place-worker.js" => page::place_worker_js(req.param("h")),
        path => match body_id(path) {
            Some(id) => export(&export_db, id),
            None => Response::not_found(),
        },
        }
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
    arenas_app_with(arenas, None)
}

/// As `arenas_app`, and (deathmatch, slice 3) the one shared match, when
/// given: `/dm/join?who=&name=&body=&form=&kit=` seats a browser
/// (`joined\n<body> <x y z mm> <yaw mrad>`, or 503 and why), and
/// `/ws?dm=<who>` plays its body.
pub fn arenas_app_with(arenas: Arc<arenas::Arenas>, dm: Option<Arc<dm::Match>>) -> (Route, Box<kit::Sockets>) {
    arenas_app_modes(arenas, dm, None)
}

/// As `arenas_app_with`, and (Shellshock) the guns-only match, when given:
/// the same lines with `&mode=guns` (`/dm/join?..&mode=guns`,
/// `/ws?dm=<who>&mode=guns`).
pub fn arenas_app_modes(arenas: Arc<arenas::Arenas>, dm: Option<Arc<dm::Match>>, guns: Option<Arc<dm::Match>>) -> (Route, Box<kit::Sockets>) {
    arenas_app_ranged(arenas, None, dm, guns)
}

/// As `arenas_app_modes`, and (the gun range, slice 1) the range's own
/// arenas, when given: `/ws?arena=<id>&mode=range` plays in arena `id` of
/// those, in the range's plan (`place::Here`, held on the socket's thread
/// for its setup and its session).
pub fn arenas_app_ranged(arenas: Arc<arenas::Arenas>, range: Option<Arc<arenas::Arenas>>, dm: Option<Arc<dm::Match>>, guns: Option<Arc<dm::Match>>) -> (Route, Box<kit::Sockets>) {
    arenas_app_places(arenas, range, Vec::new(), dm, guns)
}

/// As `arenas_app_ranged`, and the walks' own arenas by place name
/// ((beasts, slice 1) the meadow; (the tower greybox) the tower), each
/// when given: `/ws?arena=<id>&mode=<name>` plays in arena `id` of that
/// place's, in its plan.
pub fn arenas_app_places(arenas: Arc<arenas::Arenas>, range: Option<Arc<arenas::Arenas>>, walks: Vec<(&'static str, Arc<arenas::Arenas>)>, dm: Option<Arc<dm::Match>>, guns: Option<Arc<dm::Match>>) -> (Route, Box<kit::Sockets>) {
    arenas_app_floors(arenas, range, walks, dm.map(|m| dm::Floors::new(vec![m])), guns)
}

// Looking up a seat takes the floors' match locks, which can be busy
// building a respawn. Only melee sockets need that lookup.
fn socket_match<'a, M>(req: &'a Request, guns: Option<M>, floor: impl FnOnce(&str) -> Option<M>) -> Option<(M, &'a str)> {
    let who = req.param("dm")?;
    let m = if req.param("mode") == Some("guns") { guns? } else { floor(who)? };
    Some((m, who))
}

/// As `arenas_app_places`, with (the Tower's world) the melee match's
/// floors ([`dm::Floors`]): a page joins and plays on the floor it is
/// seated on, else the one people are on, else the next in turn.
pub fn arenas_app_floors(arenas: Arc<arenas::Arenas>, range: Option<Arc<arenas::Arenas>>, walks: Vec<(&'static str, Arc<arenas::Arenas>)>, floors: Option<dm::Floors>, guns: Option<Arc<dm::Match>>) -> (Route, Box<kit::Sockets>) {
    let export_arenas = arenas.clone();
    let floors = floors.filter(|f| !f.floors.is_empty()).map(Arc::new);
    let (join_floors, join_guns) = (floors.clone(), guns.clone());
    let route: Route = Box::new(move |req, _| {
        // (the weapon lab, slice 2: its page and what it asks of the server)
        if let Some(r) = lab_route(req) {
            return r;
        }
        if req.path == "/dm/join" {
            let chosen = if req.param("mode") == Some("guns") { join_guns.as_ref() } else { join_floors.as_ref().and_then(|f| f.joining(req.param("who").unwrap_or(""))) };
            let Some(m) = chosen else { return Response::not_found() };
            let p = |k: &str| req.param(k).unwrap_or("");
            let num = |k: &str| p(k).parse::<u8>().unwrap_or(u8::MAX);
            return match m.join_in(p("who"), p("name"), p("body"), num("form"), num("kit"), p("armour")) {
                Ok((body, s)) => {
                    let mut r = Response::text(format!("joined\n{body} {} {} {} {}\n", s.pos_mm[0], s.pos_mm[1], s.pos_mm[2], s.yaw_mrad));
                    r.headers.push(("X-Clash-Plan", m.plan_path()));
                    r
                }
                Err(why) => Response { status: "503 Service Unavailable", ..Response::text(format!("{why}\n")) },
            };
        }
        match req.path.as_str() {
        "/" => page::page(),
        "/game.js" => page::game_js(),
        "/grid-worker.js" => page::grid_worker_js(req.param("h")),
        "/place-worker.js" => page::place_worker_js(req.param("h")),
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
        }
    });
    let sockets: Box<kit::Sockets> = Box::new(move |mut stream, req, headers| {
        if req.path != "/ws" {
            return Some(stream);
        }
        let Some(offer) = kit::ws::wants(headers) else {
            return Some(stream);
        };
        // (deathmatch, slice 3) a page of the match
        let chosen = socket_match(req, guns.as_ref(), |who| {
            // (slice 4: the bots' helper of a floor shows its floor's key)
            floors.as_ref().and_then(|f| match who {
                "bots" => f.floors.iter().find(|m| m.key_is(req.param("key").unwrap_or(""))),
                _ => f.of(who),
            })
        });
        if let Some((m, who)) = chosen {
            // (slice 4: `/ws?dm=bots&key=<key>`, the bots' helper)
            // (bots over both cores: `&part=<n>`, which of the helpers)
            let key = if who == "bots" { Some((req.param("key").unwrap_or(""), req.param("part").and_then(|p| p.parse().ok()).unwrap_or(0))) } else { None };
            session::run_dm_with_quivers(m.clone(), who, key, stream, &offer,
                req.param("vox") == Some("1"), req.param("quivers") == Some("1"));
            return None;
        }
        // (the gun range: its own arenas, played in its plan)
        let ranged = req.param("mode") == Some("range");
        // (beasts, slice 1: the meadow's, played in its plan; the tower
        // greybox: the tower's)
        let walk = req.param("mode").and_then(|m| walks.iter().find(|(name, _)| *name == m));
        let _here = match (&range, ranged, walk) {
            (Some(_), true, _) => crate::place::index_of("range").map(crate::place::Here::set),
            (_, _, Some((name, _))) => crate::place::index_of(name).map(crate::place::Here::set),
            _ => None,
        };
        let which = match (&range, ranged, walk) {
            (Some(r), true, _) => r,
            (_, _, Some((_, w))) => w,
            _ => &arenas,
        };
        match which.enter(req.param("arena").unwrap_or("")) {
            // the lease is held until the socket closes; (weather, slice 9)
            // a run with no weather yet draws one as a page enters
            Ok(lease) => {
                let seed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos() as u64);
                if let Err(e) = weather::ensure(lease.db(), seed) {
                    eprintln!("could not draw the run's weather: {e}");
                }
                session::run(lease.db().clone(), stream, &offer)
            }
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

#[test]
fn only_melee_sockets_consult_the_floors() {
    let mut req = Request {
        method: "GET".into(),
        path: "/ws".into(),
        query: vec![("arena".into(), "a".into())],
        form: vec![],
    };
    let no_floor = |_: &str| -> Option<u8> { panic!("unexpected floor lookup") };
    assert_eq!(socket_match(&req, Some(1), no_floor), None);
    req.query.push(("mode".into(), "range".into()));
    assert_eq!(socket_match(&req, Some(1), no_floor), None);
    req.query.pop();
    req.query.push(("dm".into(), "sam".into()));
    req.query.push(("mode".into(), "guns".into()));
    assert_eq!(socket_match(&req, Some(1), no_floor), Some((1, "sam")));
    assert_eq!(socket_match(&req, None, no_floor), None);
    req.query.pop();
    assert_eq!(socket_match(&req, Some(1), |id| (id == "sam").then_some(2)), Some((2, "sam")));
    req.query.pop();
    req.query.push(("dm".into(), "bots".into()));
    assert_eq!(socket_match(&req, Some(1), |id| (id == "bots").then_some(3)), Some((3, "bots")));
}

/// The weapon lab, slice 2: its page and what it asks of the server, or
/// `None` for a path that is not the lab's.
fn lab_route(req: &Request) -> Option<Response> {
    // (cached plans: each place's plan as a file, by its hash)
    if let Some(r) = place::plan_file(&req.path, req.param("h")) {
        return Some(r);
    }
    Some(match req.path.as_str() {
        "/lab" => page::lab_page(),
        "/lab.js" => page::lab_js(),
        // the creature lab (docs/creature-format.md): look, do not touch
        "/creatures" => page::creatures_page(),
        "/creatures.js" => page::creatures_js(),
        "/creatures/list" => json_response(paperdoll::Json::Arr(creature_lab::FILES.iter().map(|(n, _)| paperdoll::Json::Str((*n).into())).collect())),
        "/creatures/man" => json_text(creature_lab::man_json()),
        "/creatures/body" => match creature_lab::kept(req.param("name").unwrap_or("")) {
            Some(j) => json_text(j.into()),
            None => Response { status: "404 Not Found", ..Response::text("no such creature\n".into()) },
        },
        "/lab/list" => json_response(lab::list_json()),
        "/lab/open" => match lab::starting_point(req.param("weapon").unwrap_or("")) {
            Some(text) => Response::text(text),
            None => Response { status: "404 Not Found", ..Response::text("no such weapon to open\n".into()) },
        },
        "/lab/readout" => match lab::readout(req.param("text").unwrap_or("")) {
            Ok(j) => json_response(j),
            Err(e) => refused(e),
        },
        // (slice 4: the test bench: one blow on a still target)
        "/lab/bench" => {
            let d = lab::bench::Test::default();
            let p = |k: &str, d: String| req.param(k).filter(|v| !v.is_empty()).map_or(d, str::to_string);
            let strength = match req.param("strength").filter(|v| !v.is_empty()).map(str::parse::<i32>) {
                None => Ok(d.strength_pm),
                Some(Ok(n)) => Ok(n),
                Some(Err(_)) => Err("strength is a whole number, per mille".to_string()),
            };
            let t = strength.map(|strength_pm| lab::bench::Test {
                target: p("target", d.target.clone()),
                attack: p("attack", d.attack.clone()),
                place: p("place", d.place.clone()),
                way: p("way", d.way.clone()),
                strength_pm,
            });
            match t.and_then(|t| lab::bench::run(req.param("text").unwrap_or(""), &t)) {
                Ok(j) => json_response(j),
                Err(e) => refused(e),
            }
        }
        "/lab/save" => {
            if req.method != "POST" {
                return Some(Response { status: "405 Method Not Allowed", ..Response::text("POST a design\n".into()) });
            }
            let text = req.param("text").unwrap_or("");
            match lab::designs_dir().map_err(|e| e.to_string()).and_then(|d| lab::remember(text, Some(&d))) {
                Ok(_) => match lab::readout(text) {
                    Ok(j) => json_response(j),
                    Err(e) => refused(e),
                },
                Err(e) => refused(e),
            }
        }
        _ => return None,
    })
}

/// A JSON answer.
fn json_response(j: paperdoll::Json) -> Response {
    json_text(j.to_string())
}

fn json_text(j: String) -> Response {
    Response { headers: vec![("Content-Type", "application/json".into())], ..Response::text(j) }
}

/// A design the lab refused, and why.
fn refused(why: String) -> Response {
    Response { status: "422 Unprocessable Entity", ..Response::text(format!("{why}\n")) }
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
