use super::*;

/// The game's own creatures are sound, and are what their files say.
#[test]
fn the_games_creatures_are_sound() {
    for (name, text) in FILES {
        let c = parse(text).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(c.name, name);
        let b = build(&c).unwrap();
        let k = check(&c, &b);
        assert!(k.wrong.is_empty(), "{name}: {:#?}", k.wrong);
    }
}

/// The checker sees a limb that hangs by a thread.
#[test]
fn a_limb_on_a_thread_is_caught() {
    let text = "clash-creature 1\nname t\nmaterial b holds 1900 1 2 1 2 0 #ffffff\nlayers l b\n\
        part body trunk - 0 100 0 l\nball body 0 100 0 100 100 100\n\
        part arm arm body 90 100 0 l\nlimb arm 90 100 0 9 200 100 0 9\nball arm 260 100 0 60 60 60\n";
    let c = parse(text).unwrap();
    let k = check(&c, &build(&c).unwrap());
    assert!(k.wrong.iter().any(|w| w.contains("hang loose") && w.contains("arm")), "{:#?}", k.wrong);
}
