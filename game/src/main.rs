use duel::{arenas, arenas_app};

fn main() {
    // the port first: a clash (another server already running) stops here,
    // before anything touches the stores
    let listener = kit::listen().expect("listen");
    let data = kit::data_dir().expect("data directory");
    // (the ladder, slice 1) the place: the ring unless DUEL_PLACE names
    // another (`field`, the ruin's, on ice; deathmatch, slice 1: `hall`)
    let place = std::env::var("DUEL_PLACE").unwrap_or_else(|_| "ring".into());
    if !duel::place::choose(&place) {
        eprintln!("DUEL_PLACE={place}: not a place (one of {}).", duel::place::PLACES.join(", "));
        std::process::exit(1);
    }
    println!("place: {place}");
    // each page plays in its own arena, a store under {data}/arenas (a
    // `{data}/arena` left from when every page shared one is not touched);
    // (the ladder, slice 1) the ring's under {data}/arenas-ring, so a store
    // never meets a plan it was not made on
    let dir = if place == "field" { format!("{data}/arenas") } else { format!("{data}/arenas-{place}") };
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
    // (the weapon lab, slice 2: the designs saved from the lab page)
    if let Ok(dir) = duel::lab::designs_dir() {
        for why in duel::lab::load_saved(&dir) {
            eprintln!("lab design skipped: {why}");
        }
    }
    // (weapon damage, slice 6: broken-off ends taken up as weapons)
    if let Ok(dir) = duel::broken::dir() {
        for why in duel::lab::load_saved(&dir) {
            eprintln!("broken end skipped: {why}");
        }
    }
    let (route, sockets) = arenas_app(arenas);
    kit::serve(listener, route, Some(sockets)).expect("serve");
}
