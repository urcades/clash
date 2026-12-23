use duel::arenas;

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
    // (deathmatch, slice 3) the one shared match, in the hall whatever the
    // place above: its own store
    // (the Tower's world, 2026-12-19: a new store for the hall as a floor of
    // the Tower; its blocks' ids moved, so the old `{data}/deathmatch`'s
    // block changes are not this hall's)
    let dm_dir = format!("{data}/deathmatch-floor");
    let dm = match duel::dm::Match::open(std::path::Path::new(&dm_dir)) {
        Ok(m) => {
            // (slice 4: the bots' helper reaches the server on its port)
            if let Ok(addr) = listener.local_addr() {
                m.set_port(addr.port());
            }
            m.keep();
            Some(m)
        }
        Err(e) => {
            eprintln!("the deathmatch is off: {e}");
            None
        }
    };
    // (the Tower's world: the melee match's second floor, the Mausoleum,
    // its own match and store; the hall's and it taken in turn)
    // (rebuilt with its stair and its wear, its blocks' ids moved: the old
    // `{data}/deathmatch-crypt`'s broken blocks would be others here)
    let crypt_dir = format!("{data}/deathmatch-mausoleum");
    let crypt = match duel::dm::Match::open_in(std::path::Path::new(&crypt_dir), duel::dm::CRYPT_PLACE, false) {
        Ok(m) => {
            if let Ok(addr) = listener.local_addr() {
                m.set_port(addr.port());
            }
            m.keep();
            Some(m)
        }
        Err(e) => {
            eprintln!("the Mausoleum's match is off: {e}");
            None
        }
    };
    // (shellshock: the guns-only match, its own store, in its own place,
    // the yard; a new store for it: the hall's block changes in the old
    // `{data}/shellshock` are not the yard's; and again when the keep's
    // stairs were rebuilt, its blocks' ids moved)
    let guns_dir = format!("{data}/shellshock-keep");
    let guns = match duel::dm::Match::open_mode(std::path::Path::new(&guns_dir), true) {
        Ok(m) => {
            if let Ok(addr) = listener.local_addr() {
                m.set_port(addr.port());
            }
            m.keep();
            Some(m)
        }
        Err(e) => {
            eprintln!("the guns-only match is off: {e}");
            None
        }
    };
    // (the gun range: its own arenas, in the range's plan whatever the
    // place above)
    let range_dir = format!("{data}/arenas-range");
    let range = if place == "range" {
        None
    } else {
        match arenas::Arenas::new(&range_dir) {
            Ok(a) => {
                let _here = duel::place::index_of("range").map(duel::place::Here::set);
                for id in a.delete_stale() {
                    println!("deleted range arena {id}: unused for a day");
                }
                a.keep();
                Some(a)
            }
            Err(e) => {
                eprintln!("the range is off: could not make {range_dir}: {e}.");
                None
            }
        }
    };
    // (beasts, slice 1: the meadow's own arenas, in its plan whatever the
    // place above; the tower greybox: the tower's, so)
    let mut walks = Vec::new();
    for name in ["meadow", "tower"] {
        if place == name {
            continue;
        }
        let dir = format!("{data}/arenas-{name}");
        match arenas::Arenas::new(&dir) {
            Ok(a) => {
                let _here = duel::place::index_of(name).map(duel::place::Here::set);
                for id in a.delete_stale() {
                    println!("deleted {name} arena {id}: unused for a day");
                }
                a.keep();
                walks.push((name, a));
            }
            Err(e) => eprintln!("the {name} is off: could not make {dir}: {e}."),
        }
    }
    let floors = duel::dm::Floors::new(dm.into_iter().chain(crypt).collect());
    let (route, sockets) = duel::arenas_app_floors(arenas, range, walks, Some(floors), guns);
    std::thread::spawn(duel::page::warm); // (what a joining page downloads, compressed before it asks)
    kit::serve(listener, route, Some(sockets)).expect("serve");
}
