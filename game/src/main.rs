use duel::{arenas, arenas_app};

fn main() {
    // the port first: a clash (another server already running) stops here,
    // before anything touches the stores
    let listener = kit::listen().expect("listen");
    let data = kit::data_dir().expect("data directory");
    // each page plays in its own arena, a store under {data}/arenas (a
    // `{data}/arena` left from when every page shared one is not touched)
    let dir = format!("{data}/arenas");
    let arenas = match arenas::Arenas::new(&dir) {
        Ok(a) => a,
        Err(e) => {
            eprintln!("could not make the arenas' directory {dir}: {e}.");
            std::process::exit(1);
        }
    };
    for id in arenas.delete_stale() {
        println!("deleted arena {id}: unused for a day");
    }
    arenas.keep();
    let (route, sockets) = arenas_app(arenas);
    kit::serve(listener, route, Some(sockets)).expect("serve");
}
