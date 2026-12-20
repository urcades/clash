//! Mirror the Fold3 inputs of feeds::Hub::open without its consumer threads.
//! One receiver per subscription, including repeated tables. Consume only
//! after timing so the comparison isolates the publisher's side.

use duel::schema::ArenaRead;

#[derive(Default)]
pub(super) struct Counts {
    pub deliveries: usize,
    pub changes: usize,
    pub opening: usize,
}

pub(super) type Drain = Box<dyn FnOnce(u64, &mut Counts)>;

pub(super) fn subscribe(r: &ArenaRead<'_>) -> Vec<Drain> {
    let mut drains = Vec::<Drain>::new();
    macro_rules! listen {
        ($($table:ident),+ $(,)?) => {
            $(
                let feed = r.$table.subscribe();
                drains.push(Box::new(move |first, counts| {
                    let mut previous = first - 1;
                    let mut one = Counts::default();
                    while let Some(commit) = feed.try_recv().unwrap() {
                        assert!(commit.epoch > previous);
                        previous = commit.epoch;
                        one.deliveries += 1;
                        one.changes += commit.changes.len();
                        if commit.epoch == first {
                            one.opening += commit.changes.len();
                        }
                    }
                    counts.deliveries += one.deliveries;
                    counts.changes += one.changes;
                    counts.opening += one.opening;
                    println!(
                        "stats: receiver table={} deliveries={} changes={} opening={}",
                        stringify!($table), one.deliveries, one.changes, one.opening,
                    );
                }));
            )+
        };
    }
    listen!(
        voxels,
        pieces,
        holds,
        items,
        place_changes,
        water,
        sluice,
        intact,
        items,
        run_weather,
        mechs,
        breaks,
        shut,
        deaths,
        tuning,
        baseline,
        bodies,
        profiles, // Characters
        blood,
        profiles,
        retches,
        breaths,
        wounds,
        grabs,
        holds,
        caps,
        pains,
        wounds,
        items,
        wounds,
        items,
        caps,
        part_works,
        intact,
        item_voxels,
        items,
    );
    drains
}
