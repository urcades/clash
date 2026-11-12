use std::sync::Arc;

use duel::{app, arms, bodies, schema};

fn main() {
    let data = kit::data_dir().expect("data directory");
    let store = format!("{data}/arena");
    let opened = schema::open(&store).and_then(|db| {
        bodies::ensure_spawned(&db)?;
        arms::seed(&db)?;
        Ok(db)
    });
    let db = match opened {
        Ok(db) => Arc::new(db),
        Err(e) => {
            eprintln!(
                "could not open the store at {store}: {e}. If the stored format has \
                 changed, delete {store} and start again."
            );
            std::process::exit(1);
        }
    };
    let (route, sockets) = app(db);
    let listener = kit::listen().expect("listen");
    kit::serve(listener, route, Some(sockets)).expect("serve");
}
