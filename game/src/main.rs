use std::sync::Arc;

use duel::{app, bodies, schema};

fn main() {
    let data = kit::data_dir().expect("data directory");
    let db = match schema::open(&format!("{data}/arena")) {
        Ok(db) => Arc::new(db),
        Err(e) => {
            eprintln!(
                "could not open data/arena: {e}. If the stored format has changed, \
                 delete data/arena and start again."
            );
            std::process::exit(1);
        }
    };
    bodies::ensure_spawned(&db).expect("spawn bodies");
    let (route, sockets) = app(db);
    let listener = kit::listen().expect("listen");
    kit::serve(listener, route, Some(sockets)).expect("serve");
}
