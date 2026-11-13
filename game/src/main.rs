use std::sync::Arc;

use duel::{app, arms, bodies, schema};

fn main() {
    // the port first: a clash (another server already running) stops here,
    // before anything touches the store
    let listener = kit::listen().expect("listen");
    let data = kit::data_dir().expect("data directory");
    let store = format!("{data}/arena");
    let now_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let db = match schema::open_store(&store, now_secs) {
        Ok((db, moved)) => {
            if let Some(moved) = moved {
                let saved = match moved.from {
                    Some(v) if v > schema::FORMAT_VERSION => {
                        format!("a newer version (format {v})")
                    }
                    Some(v) => format!("an older version (format {v})"),
                    None => "an older version (no format marker)".to_string(),
                };
                println!(
                    "the saved arena at {store} was from {saved}; moved it to {} and started a \
                     fresh arena (this server reads format {})",
                    moved.to.display(),
                    schema::FORMAT_VERSION
                );
            }
            db
        }
        Err(schema::OpenError::InUse) => {
            eprintln!(
                "another server is using the arena at {store} (its store is locked); stop \
                 that server first. Nothing was moved or changed."
            );
            std::process::exit(1);
        }
        Err(e @ schema::OpenError::Failed { moved: Some(_), .. }) => {
            eprintln!("could not open a fresh store at {store}: {e}.");
            std::process::exit(1);
        }
        Err(e) => {
            eprintln!(
                "could not open the store at {store}: {e}. Nothing was moved or deleted; to \
                 start a fresh arena, stop the server and move {store} and {store}.format aside."
            );
            std::process::exit(1);
        }
    };
    if let Err(e) = bodies::ensure_spawned(&db).and_then(|()| arms::seed(&db)) {
        eprintln!("could not set up the arena at {store}: {e}.");
        std::process::exit(1);
    }
    let (route, sockets) = app(Arc::new(db));
    kit::serve(listener, route, Some(sockets)).expect("serve");
}
