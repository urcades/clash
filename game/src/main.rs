use std::sync::Arc;

use duel::{app, arms, bodies, schema};

fn main() {
    let data = kit::data_dir().expect("data directory");
    let store = format!("{data}/arena");
    let now_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let opened = schema::open_store(&store, now_secs).and_then(|(db, moved)| {
        bodies::ensure_spawned(&db).map_err(|e| e.to_string())?;
        arms::seed(&db).map_err(|e| e.to_string())?;
        Ok((db, moved))
    });
    let db = match opened {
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
            Arc::new(db)
        }
        Err(e) => {
            eprintln!(
                "could not open the store at {store}: {e}. Nothing was moved or deleted; \
                 move {store} and {store}.format aside to start a fresh arena."
            );
            std::process::exit(1);
        }
    };
    let (route, sockets) = app(db);
    let listener = kit::listen().expect("listen");
    kit::serve(listener, route, Some(sockets)).expect("serve");
}
