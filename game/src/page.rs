//! The page and its script. The client's files are embedded and joined in
//! dependency order.

use kit::http::{Response, fnv};

const FILES: [&str; 96] = [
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
    include_str!("../client/groom.js"),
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
    include_str!("../client/snow.js"),
    include_str!("../client/gale.js"),
    include_str!("../client/fog.js"),
    include_str!("../client/cold.js"),
    include_str!("../client/debris.js"),
    include_str!("../client/render.js"),
    include_str!("../client/panel.js"),
    include_str!("../client/mortal.js"),
    include_str!("../client/readout.js"),
    include_str!("../client/doll.js"),
    include_str!("../client/crouch.js"),
    include_str!("../client/wind.js"),
    include_str!("../client/stage.js"),
    include_str!("../client/belt.js"),
    include_str!("../client/bow.js"),
    include_str!("../client/throw.js"),
    include_str!("../client/gun.js"),
    include_str!("../client/lodged.js"),
    include_str!("../client/pain.js"),
    include_str!("../client/organs.js"),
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
    include_str!("../client/chooser.js"),
    include_str!("../client/terminal.js"),
    include_str!("../client/growth.js"),
    include_str!("../client/main.js"),
];

fn script() -> String {
    FILES.join("\n")
}

/// `GET /`: a full-window canvas and the script, versioned by its hash.
pub fn page() -> Response {
    let v = fnv(script().as_bytes());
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
    Response::file("text/javascript; charset=utf-8", script().into_bytes())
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
pub fn grid_worker_js() -> Response {
    Response::file("text/javascript; charset=utf-8", format!("self.window = self;\n{}", WORKER_FILES.join("\n")).into_bytes())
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
