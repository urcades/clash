//! Live-editable tuning values. Values are thousandths; the table holds
//! only overrides, and every knob falls back to its default.

use fold3::schema::Db;

use crate::schema::{Arena, ArenaRead};

pub struct Knob {
    pub key: &'static str,
    pub default: i64,
    pub min: i64,
    pub max: i64,
}

const fn knob(key: &'static str, default: i64, min: i64, max: i64) -> Knob {
    Knob {
        key,
        default,
        min,
        max,
    }
}

pub const KNOBS: &[Knob] = &[
    knob("move.sv_gravity", 27500, 1000, 100000),
    knob("move.sv_maxspeed", 8000, 500, 40000),
    knob("move.sv_accelerate", 10000, 0, 100000),
    knob("move.sv_airaccelerate", 100000, 0, 1000000),
    knob("move.sv_friction", 4000, 0, 50000),
    knob("move.sv_stopspeed", 2500, 0, 20000),
    knob("move.JUMP_HEIGHT", 1200, 100, 10000),
    // (the arena, slice 1) the most a body steps up in its stride (m ×
    // 1000: 0.3 m); higher needs a jump, and past the jump a stair
    knob("move.STEP", 300, 0, 2000),
    // the dash (stage 3C): a short, low step with no cooldown
    knob("move.BOOST_SPEED", 12500, 1000, 200000),
    knob("move.BOOST_MS", 200000, 20000, 2000000),
    knob("move.BOOST_EXIT", 6000, 0, 100000),
    knob("move.BOOST_COOLDOWN", 0, 0, 30000000),
    knob("move.TAP_MS", 250000, 50000, 1000000),
    // (hazards, slice 1) how well feet hold on ice, per mille of their hold
    // on anything else: the friction and the push of the stride on it
    knob("move.ICE_GRIP", 150, 0, 1000),
    // (weather, slice 2) how well feet hold on wet stone, timber and iron
    // under the rain (per mille, as ICE_GRIP); wet earth and grass hold
    // halfway between this and dry
    knob("move.WET_GRIP", 600, 0, 1000),
    // (weather, slice 3) how well feet hold on packed snow (per mille, as
    // ICE_GRIP): a trodden path, a footprint
    knob("move.SNOW_GRIP", 400, 0, 1000),
    // (weather, slice 7) how well feet hold in oil on the ground (per
    // mille, as ICE_GRIP, by the oil's share of the liquid underfoot)
    knob("move.OIL_GRIP", 300, 0, 1000),
    knob("cam.fov_deg", 90000, 40000, 130000),
    knob("cam.third_back", 3000, 500, 10000),
    knob("cam.third_up", 600, -1000, 5000),
    knob("cam.sensitivity", 2500, 100, 20000),
    // read by the browser only: looking down 60°, how far the first-person
    // eye leans forward and how much lower it sits (mm)
    knob("cam.down_forward", 250, 0, 600),
    knob("cam.down_drop", 50, 0, 300),
    // overhead camera, read by the browser only (metres, degrees, seconds)
    knob("cam.over_pitch_deg", 50000, 20000, 85000),
    knob("cam.over_fov_deg", 30000, 10000, 90000),
    knob("cam.over_dist", 22000, 5000, 80000),
    knob("cam.over_follow", 8000, 500, 30000),
    knob("cam.over_lean", 1000, 0, 4000),
    knob("cam.over_turn", 540000, 90000, 2000000),
    knob("cam.over_pick_px", 12000, 2000, 40000),
    knob("cam.over_waist", 500, 300, 1000),
    knob("strike.cut_cost", 60, 0, 1000),
    knob("strike.crush_cost", 20, 0, 1000),
    knob("strike.speed_gain", 10000, 0, 50000),
    knob("strike.floor", 8000, 0, 100000),
    // (deeper cuts, the owner's "Full drop", 2026-12-15: 200 → 45, the
    // least that lets a fully charged light katana at 45° into a bare
    // upper arm cut all its flesh and go around the bone: the arm hangs)
    knob("strike.bind", 45, 0, 1000),
    // (deeper cuts, slice 2) an edge that cannot shear a bone voxel goes
    // around it, paying this share of its cut cost as drag, per mille
    knob("strike.bone_drag_pm", 1000, 0, 5000),
    knob("strike.hit_pause_ms", 60000, 0, 500000),
    // a held attack: the hold after the windup that charges it fully, the
    // momentum gain at full charge (×(1 + gain × charge)) and how much
    // shorter its active stage is then
    knob("strike.charge_ms", 900000, 1000, 10000000),
    knob("strike.charge_gain", 1500, 0, 10000),
    knob("strike.charge_quicken", 250, 0, 900),
    // (the flail, slice 2: game/client/flail.js) held, a flail's haft's tip
    // goes round a circle this big (mm × 1000); the arm urges the head round
    // with this share of its force at the hand (thousandths); the chain's
    // pull gives the arm toward the head by this share of it (thousandths)
    knob("flail.spin_mm", 150000, 0, 400000),
    knob("flail.spin_push", 250, 0, 5000),
    knob("flail.pull", 300, 0, 3000),
    // (the flail, slice 3: game/src/flail.rs) how far a claimed chain's
    // points, its fixing on the haft and the head on its end may be from
    // where the chain's length puts them (mm × 1000)
    knob("flail.slack_mm", 40000, 0, 500000),
    // (the flail, slice 4: the wrap) the chain's half thickness (mm ×
    // 1000: each link a capsule of it, in the browser and the server);
    // the share of the head's speed a wrap's stop costs; the share of the
    // head's momentum the guard or shield the chain wraps takes as its
    // load (thousandths)
    knob("flail.link_mm", 8000, 0, 50000),
    knob("flail.wrap_cost_pm", 150, 0, 1000),
    knob("flail.wrap_load_pm", 500, 0, 2000),
    // a pointed zone pierces when the weapon travels within this cosine
    // of its own axis (a thrust); a pierced voxel costs this share of a
    // cut's unbound cost
    knob("strike.thrust_cos", 820, 500, 1000),
    knob("strike.pierce_cost", 500, 50, 1000),
    // blunt blows: skin and fat split (crush) only at split thousandths of
    // their crush threshold, and bruise otherwise, paying skin_cost of a
    // crush; crushed tissue bursts at burst thousandths of its threshold;
    // the momentum reaching skin or fat that bruises it to level 1, 2, 3
    knob("blunt.split", 30000, 0, 100000),
    knob("blunt.burst", 2750, 0, 100000),
    knob("blunt.skin_cost", 300, 0, 10000),
    knob("blunt.bruise_1", 80000, 0, 100000000),
    knob("blunt.bruise_2", 560000, 0, 100000000),
    knob("blunt.bruise_3", 600000, 0, 100000000),
    // a limb bone is partly broken where a row keeps at most this share
    // of its spawn bone intact
    knob("break.partly", 500, 100, 900),
    // (fix-ups, call 5) the skull is cracked, then crushed, when this share
    // of its bone is crushed or gone (thousandths of a thousandth); a later
    // blow at broken ribs drives them into this many lung voxels in all, a
    // crushing blow on a crushed skull into this many brain voxels
    knob("break.skull_crack_pm", 40000, 1000, 1000000),
    knob("break.skull_crush_pm", 300000, 1000, 1000000),
    knob("break.rib_lung", 3000, 0, 100000),
    knob("break.skull_brain", 6000, 0, 100000),
    // severing: the most loose debris pieces the arena keeps (persistence:
    // dropped items and corpses never count; "it should all persist")
    knob("sever.max_pieces", 4000000, 0, 100000000),
    // a structural voxel holds only with this many structural neighbours of
    // its 26; a loose group smaller than crumb_max voxels is only crumbs
    knob("sever.bridge_min", 3000, 0, 7000),
    knob("sever.crumb_max", 6000, 0, 1000000),
    // a new piece's start: along the blade, fling mm/s per unit of the
    // momentum the blade kept past the body, plus a push away from the
    // body, held to max_speed (mm/s)
    knob("sever.fling", 5000, 0, 100000),
    knob("sever.push_mm_s", 600000, 0, 10000000),
    knob("sever.max_speed_mm_s", 9000000, 0, 100000000),
    // the most open wounds one body keeps
    knob("blood.max_wounds", 16000, 0, 1000000),
    // read by the browser's blood code only: how much a wound bleeds, how
    // long its flow takes to fall to a drip on a body and to run dry on a
    // piece (ms), the drip it falls to, and the most drops in the air
    knob("blood.rate", 3000, 0, 10000),
    knob("blood.fade_ms", 14000000, 100000, 60000000),
    knob("blood.piece_dry_ms", 4000000, 100000, 60000000),
    knob("blood.drip", 5000, 0, 50000),
    knob("blood.max_drops", 3000000, 0, 5000000),
    // read by the browser only: the least peak rate of a fresh wound,
    // drops per second
    knob("blood.min_rate", 10000, 0, 100000),
    // the most painted cells the place's faces and the field's walls keep
    knob("blood.max_cells", 120000000, 0, 120000000),
    // (bodies, slice 3: blood in the world) read by the browser only: how
    // often a full wet cell on a side face runs a cell down (ms), how long
    // blood hangs under an underside before it drips (ms), how old blood
    // is when it goes tacky and when dry (s), and how often water washes a
    // level off (ms; half that in running water)
    knob("blood.run_ms", 120000, 10000, 10000000),
    knob("blood.hang_ms", 1500000, 0, 60000000),
    knob("blood.tacky_s", 60000, 0, 3600000),
    knob("blood.dry_s", 300000, 0, 36000000),
    knob("blood.wash_ms", 2000000, 100000, 60000000),
    // read by the browser only: whether the clone turns and backs away
    // (0 off, 1000 on), and how near the player must come for it to back
    // away (mm)
    knob("clone.evade", 1000, 0, 1000),
    knob("clone.evade_range_mm", 1800000, 0, 20000000),
    // read by the browser only: how the clone fights. Its walk (mm/s; the
    // player's walk since fix-ups, call 6: 2.8 m/s, was 1.6), the share of
    // its swings that are light, heavy, charged (per mille), and how long
    // it pauses between swings, between the least and the most
    knob("clone.walk_mm_s", 2800000, 0, 8000000),
    knob("clone.light", 600, 0, 1000),
    knob("clone.heavy", 250, 0, 1000),
    knob("clone.charged", 150, 0, 1000),
    knob("clone.pause_min_ms", 600000, 0, 10000000),
    knob("clone.pause_max_ms", 1200000, 0, 10000000),
    // read by the browser only (stage 3E-1, the clever clone's feet): its
    // mind (0 the plain mind of 3A-3, exactly; else the clever feet over
    // it), its skill (0 to 10, stored in thousandths) and its boldness (per
    // mille: 0 the coward's end, 1000 the berserker's)
    knob("clone.mind", 1000, 0, 1000),
    knob("clone.skill", 5000, 0, 10000),
    knob("clone.bold_pm", 400, 0, 1000),
    // read by the browser only (stage 3E, the clever clone's second
    // slice): how strongly being hurt makes it careful, per mille (0:
    // injuries change nothing in its feet; its boldness offsets it)
    knob("clone.fear_pm", 600, 0, 1000),
    knob("clone.flee_mm", 1000, 0, 5000),
    // read by the browser only (stage 3E, the clever clone's fourth slice:
    // its senses): on (1000: it knows only what its eyes and ears give it,
    // a moment late; 0: it is told the truth, as before); the HUD line of
    // what it believes (0 off); its reaction time's trim (per mille, never
    // under 180 ms); each eye's field to its own side and across (degrees,
    // in thousandths); how long it remembers where it last saw or heard
    // the player (ms, in thousandths); its hearing's reach (per mille)
    knob("clone.senses", 1000, 0, 1000),
    knob("clone.show", 0, 0, 1000),
    knob("clone.react_pm", 1000, 0, 5000),
    knob("clone.eye_out_deg", 100000, 0, 180000),
    knob("clone.eye_in_deg", 60000, 0, 180000),
    knob("clone.memory_ms", 3000000, 0, 30000000),
    knob("clone.hear_pm", 1000, 0, 5000),
    // stage 3E-2, the clever clone's blade (browser): on (0: the plain
    // mind's blow), and the reading's trim (design 5)
    knob("clone.blade", 1000, 0, 1000),
    knob("clone.read_pm", 1000, 0, 5000),
    // stage 3E-3, the clever clone's guard (browser): on (0: it never
    // raises a guard or steps out of a blow on its own), and the parry
    // timing's trim (design 5)
    knob("clone.guard", 1000, 0, 1000),
    knob("clone.parry_pm", 1000, 0, 5000),
    // stage 3E-4, the clever clone's wind and dash (browser): on (0: the
    // plain mind's rest rule, no dash, run or duck of its own), and its run
    // (thousandths of a mm/s, as clone.walk_mm_s: 6 m/s)
    knob("clone.pace", 1000, 0, 1000),
    knob("clone.run_mm_s", 6000000, 0, 8000000),
    // stage 3E-5, the clever clone's gear (client-side, gear.js): 0 is
    // exactly the clone before it; its least time between changes of weapon
    knob("clone.gear", 1000, 0, 1000),
    knob("clone.regear_ms", 20000, 0, 120000),
    // fix-ups, call 1 (browser, gear.js): the rack items scoring within
    // this of the best (per mille of a score) are picked among at random,
    // so the spear does not win every trip; 0: the best, as before
    knob("gear.pick_margin_pm", 200, 0, 1000),
    // fix-ups, 4.3 (browser, gear.js): how long after its shove it looks
    // for the player's guard knocked open, to follow with a quick blow (ms)
    knob("gear.follow_ms", 400, 0, 3000),
    // items as matter, slice 3b: the clone reads the armour it faces (0:
    // exactly the clone before it), and what a blow that would not get
    // through the piece it is aimed at counts in a weapon's score, of one
    // that would (per mille)
    knob("clone.armour", 1000, 0, 1000),
    knob("clone.unfit_pm", 200, 0, 1000),
    // the armour stand (6d), slice 2: a new clone spawns bare and dresses
    // at its own stand (browser: dress.js); 0: its respawn rolls its suit,
    // exactly as before
    knob("clone.stand", 1000, 0, 1000),
    // The sight.* knobs are in their own units, NOT thousandths: unlike
    // every other `_ms` knob (stored in thousandths of a ms, so
    // `blood.fade_ms` 14000000 is 14 s), `sight.*_ms` are plain
    // milliseconds (3000 is 3 s); the browser reads them so.
    // An eye swollen shut by a blunt blow stays shut this long (added to
    // the server clock) for a bruise level of 1, 2 or 3
    knob("sight.shut_1_ms", 3000, 500, 30000),
    knob("sight.shut_2_ms", 5500, 500, 30000),
    knob("sight.shut_3_ms", 8000, 500, 30000),
    // read by the browser only: the fade back in over the end of a shut
    // (ms), the share of shading the murk keeps (per mille), the soft edge
    // of the blind side (thousandths of a degree), a noise ring's speed
    // (mm/s), how long an outline lasts (ms) and how bright it is (per
    // mille)
    knob("sight.clear_ms", 1000, 0, 5000),
    knob("sight.murk_keep", 120, 0, 600),
    knob("sight.blend_deg", 6000, 0, 30000),
    knob("sight.ring_speed", 12000, 1000, 60000),
    knob("sight.outline_ms", 1000, 100, 5000),
    knob("sight.outline", 700, 0, 1000),
    // (weather and light, slice L4: read by the browser only) the one sight
    // measure (Sight.seen): the share of a thing an eye must get through
    // the dark and the air to see it (per mille; 50: as the air's "seen
    // through to"), how much a viewer's own light (a lit torch in hand, or
    // aflame) dims what it sees lit (per mille), and (yard light,
    // 2026-12-17) how bright the moon is: its light, and by night the
    // sky's ambient, × this per mille, drawn and seen alike (1000: as it
    // was; 2000: Ed's dark yard made readable)
    knob("sight.seen_pm", 50, 0, 1000),
    knob("sight.dazzle_pm", 300, 0, 1000),
    knob("sight.moon_pm", 2000, 0, 6000),
    // weapons clash: what a gram of a merely carried weapon brings
    // (thousandths of momentum), what two hands on it multiply that by,
    // the share it keeps at its tip (falling linearly from its base), how
    // near even (thousandths of the larger) both stop; stage 3D-2: the
    // weight of arm behind a blow in line, per arm driving it (grams), how
    // much of an attack's force over its weapon's light counts in a cut
    // (per mille), the most speed either weapon is credited with
    // (thousandths of mm/s, as sever.max_speed_mm_s); and
    // (read by the browser only) how long a knocked weapon's arm gives and
    // how far its weapon's tip is pushed at most (mm)
    knob("clash.carried_pm", 11, 0, 1000),
    knob("clash.two_hands_pm", 1300, 1000, 3000),
    knob("clash.tip_pm", 500, 0, 1000),
    knob("clash.even_pm", 250, 0, 1000),
    knob("clash.arm_g", 6000, 0, 20000),
    knob("clash.drive_pm", 1000, 0, 1000),
    knob("clash.max_speed_mm_s", 40000000, 0, 100000000),
    knob("clash.give_ms", 250000, 0, 2000000),
    knob("clash.give_mm", 300, 0, 1000),
    // the guard (stage 3B-2): how long raising it takes (thousandths of a
    // ms); what a gram of its weight brings (stage 3D-2: thousandths of
    // momentum, the weight worked out from its parts); the
    // share of it a blow travelling along the guarding weapon meets (one
    // across it meets all); the load it holds before it is knocked open
    // (thousandths of its weight with hands), how fast that load drains
    // (thousandths of momentum a second), how long it is knocked open
    // (thousandths of a ms), and how far a stopped blow pushes the blocker
    // at most (mm, read by the browser)
    knob("guard.raise_ms", 120000, 0, 2000000),
    knob("guard.weight_pm", 930, 0, 10000),
    knob("guard.glance_pm", 650, 0, 1000),
    knob("guard.hold_pm", 1200, 100, 20000),
    knob("guard.drain_per_s", 100000, 0, 10000000),
    knob("guard.open_ms", 1050000, 0, 5000000),
    knob("guard.push_mm", 275, 0, 1000),
    // stage 3D-3: the weight in grams at or under which a guard rises in
    // guard.raise_ms (heavier, raise_ms × weight ÷ raise_g; 0 turns it
    // off), and, read by the browser only, the weight past which a raised
    // guard slows the walk
    // (2900, Task 10: the round shield, 2891 g, rises as fast as a sword
    // guard; the kite, 5593 g, about twice as slowly, 1.93 times)
    knob("guard.raise_g", 2900, 0, 50000),
    knob("guard.walk_g", 4500, 0, 50000),
    // a shield's face (stage 3D-3): how long an edge its face stopped is
    // held in it at most when the face yields to it (thousandths of a ms,
    // all of it when the blow brought at least what the shield did), and
    // what share of what a point lost going through such a face it keeps
    // (thousandths)
    // (499 999, ruling S12: the largest for which the longest possible
    // bite, bite_ms ÷ 1000 whole ms when the blow brings at least what the
    // shield does, stays under half a second; the sword heavy the round
    // shield stops is held 52 to 81 ms in the recorded scenes)
    knob("shield.bite_ms", 499999, 0, 2000000),
    knob("shield.pierce_pm", 500, 0, 1000),
    // the parry (stage 3B-3): how long after a fresh press's raise a
    // meeting still parries, and how long a guard must have been down for
    // a press to be fresh (thousandths of a ms); how long a parried
    // attacker is opened per whole unit of its weapon's guard weight
    // (thousandths of a ms), what two hands multiply that by (thousandths),
    // and its shortest and longest (thousandths of a ms); what a strike's
    // starting momentum is multiplied by on an opened body (thousandths);
    // how far the parried attacker is knocked back (mm) and, read by the
    // browser only, over how long (thousandths of a ms)
    knob("parry.window_ms", 240000, 0, 1000000),
    knob("parry.rest_ms", 300000, 0, 5000000),
    knob("parry.open_pm", 1343, 0, 10000),
    knob("parry.open_two_hands_pm", 700, 100, 2000),
    knob("parry.open_min_ms", 900000, 0, 5000000),
    knob("parry.open_max_ms", 1900000, 0, 5000000),
    knob("parry.force_pm", 1500, 1000, 5000),
    knob("parry.back_mm", 700, 0, 3000),
    knob("parry.back_ms", 400000, 0, 2000000),
    // read by the browser only: the crouch's drop (mm), its pace (mm/s,
    // stored as clone.walk_mm_s) and how long going down or up takes
    // (thousandths of a ms)
    knob("crouch.drop_mm", 300, 0, 600),
    knob("crouch.speed_mm_s", 800000, 0, 8000000),
    knob("crouch.ms", 150000, 0, 2000000),
    // wind (stage 3C), one store per body against a whole body's 1000.
    // Read by the browser only: what a dash, a light, a heavy, a full
    // charge and a jump spend (plain units), what holding a charge and
    // running spend (thousandths a second), what a stopped blow spends per
    // 1000 whole units of momentum the guard took, the refill (thousandths
    // a second), the share of it while guarding (per mille), the pause
    // after spending before it refills and the gasp (thousandths of a ms)
    knob("wind.dash", 180, 0, 2000),
    knob("wind.light", 70, 0, 2000),
    knob("wind.heavy", 140, 0, 2000),
    knob("wind.charge", 100, 0, 2000),
    knob("wind.jump", 60, 0, 2000),
    knob("wind.hold_per_s", 40000, 0, 2000000),
    knob("wind.run_per_s", 35000, 0, 2000000),
    knob("wind.block", 320, 0, 2000),
    knob("wind.regen_per_s", 160000, 0, 2000000),
    knob("wind.guard_regen_pm", 400, 0, 1000),
    knob("wind.rest_ms", 1400000, 0, 10000000),
    // read by the server too: wind at or above this is full strength
    // (per mille of a whole body's 1000)
    knob("wind.fresh_pm", 500, 0, 1000),
    // read by the browser only: the gasp (thousandths of a ms) and the
    // least share of a dash's distance at no wind (per mille)
    knob("wind.gasp_ms", 1000000, 0, 10000000),
    knob("wind.dash_floor_pm", 500, 0, 1000),
    // read by the server too: the least share of a swing's force at no
    // wind (per mille)
    knob("wind.force_floor_pm", 600, 0, 1000),
    // read by the browser only: how much longer a windup is at no wind
    // (thousandths)
    knob("wind.windup_pm", 1400, 1000, 3000),
    // read by the server too: the least share of what a guard brings and
    // holds at no wind (per mille), and how much more slowly it rises then
    // (thousandths)
    knob("wind.guard_floor_pm", 600, 0, 1000),
    knob("wind.raise_pm", 1400, 1000, 3000),
    // read by the browser only: the least share of a jump's height at no
    // wind (per mille); the capacity lost per thousandth of lung lost and
    // the least capacity (per mille); the wind under which the clone rests
    // and at which it is ready again; whether the testing bars show (0 off,
    // 1000 on, as clone.evade); and the dash's drop (mm, as crouch.drop_mm)
    knob("wind.jump_floor_pm", 600, 0, 1000),
    knob("wind.lung_gain", 25, 0, 200),
    knob("wind.lungs_floor_pm", 150, 0, 1000),
    // (fix-ups, call 5) each broken rib slows the wind's return by this
    // share (per mille), never below ribs_floor_pm of it
    knob("wind.rib_pm", 80, 0, 1000),
    knob("wind.ribs_floor_pm", 400, 0, 1000),
    knob("wind.clone_rest", 250, 0, 1000),
    knob("wind.clone_ready", 700, 0, 1000),
    knob("wind.show", 0, 0, 1000),
    knob("dash.drop_mm", 350, 0, 600),
    // stage 3D-4: how long putting an item away or drawing it takes
    // (thousandths of a ms); that hand neither strikes nor guards meanwhile,
    // and the browser draws the arm's move over it
    knob("stow.move_ms", 500000, 0, 2000000),
    // stage 3E: how long the dead clone lies before a new one may be asked
    // for (thousandths of a ms); the browser reads it and asks once that
    // long has passed, the server refuses a `spawn` sooner
    knob("spawn.delay_ms", 3000000, 0, 600000000),
    // creatures, slice 1a (`creature::draw`): how often a new opponent is
    // a woman (thousandths), and a pin for testing: 0 the mix, 1 a man, 2
    // a woman, 3 (slice 1b) an orc, 4 (slice 2) an undead, 5 (slice 3) a
    // skeleton, 6 (slice 4) an automaton (thousandths: 1000 ... 6000)
    knob("spawn.female_pm", 500000, 0, 1000000),
    knob("spawn.pin", 0, 0, 6000),
    // creatures, slice 1b (`creature::WEIGHTS`): the draw's weights by
    // kind (slice 5: the undead's, the skeleton's and the automaton's
    // after the orc's knobs); the orc's grit is rolled between its own two (per
    // mille), and its figures are one of its builds' each moved by up to
    // `orc.spread_pm` (per mille) of itself
    knob("spawn.human", 50000, 0, 1000000),
    knob("spawn.orc", 26000, 0, 1000000),
    knob("orc.grit_min_pm", 1300000, 500000, 3000000),
    knob("orc.grit_max_pm", 2000000, 500000, 3000000),
    knob("orc.spread_pm", 100000, 0, 1000000),
    // creatures, slice 5 (design 9.2, open question 5 as guessed): the
    // rarer kinds' weights in the draw, beside `spawn.human` and
    // `spawn.orc`
    knob("spawn.undead", 8000, 0, 1000000),
    knob("spawn.skeleton", 8000, 0, 1000000),
    knob("spawn.automaton", 8000, 0, 1000000),
    // creatures, slice 2 (the undead; `spawn.pin` 4 pins one): what its
    // wounds drain, of what a man's would (per mille): they ooze, never
    // spurt
    knob("undead.ooze_pm", 300000, 0, 1000000),
    // creatures, slice 3 (the skeleton; `spawn.pin` 5 pins one): how many
    // structural neighbours (of 26) one of its voxels holds by, in place of
    // `sever.bridge_min`: its bone has no flesh round it to hold by
    knob("skeleton.bridge_min", 1000, 0, 7000),
    // creatures, slice 4 (the automaton; `spawn.pin` 6 pins one): its oil
    // at spawn whatever its weight (ml); the line below which it slows
    // (per mille of full: its pace and push fall in step with what is
    // left); the share of one plate piece's voxels a blow must take off
    // or push in to tear it off (per mille); how long prying a plate off
    // takes (ms; half that with a blade in a hand); how much of its oil
    // it burns a second while aflame (µl); how near a rig joint crushed
    // frame jams the segment that joint turns (mm)
    knob("auto.oil_ml", 4000000, 0, 20000000),
    knob("auto.slow_pm", 500000, 0, 1000000),
    knob("auto.knock_pm", 250000, 0, 1000000),
    knob("auto.pry_ms", 3000000, 0, 20000000),
    knob("auto.burn_ul", 40000000, 0, 1000000000),
    knob("auto.jam_mm", 50000, 0, 200000),
    // blood, slice 1 (`blood.rs`): blood per kilogram at spawn (ml/kg);
    // the woozy and faint lines (thousandths of full); the most time one
    // settle counts (ms); what one opened voxel lets out, by tissue
    // (ml/s; an artery voxel as muscle; skin, fat and bone none); what an
    // opened artery lets out, by run (ml/s; a limb's stump by rule); what a
    // wound into the heart lets out on top (ml/s, once); and the share of
    // that crushed flesh bleeds inside (per mille).
    // Calibrated so the design's clocks hold on the default body (the
    // ignored `blood::tests::print_clocks`).
    knob("bleed.ml_per_kg", 75000, 1000, 1000000),
    knob("bleed.woozy_pm", 600000, 0, 1000000),
    knob("bleed.faint_pm", 250000, 0, 1000000),
    knob("bleed.max_step_ms", 1000000, 0, 10000000),
    knob("bleed.muscle", 6500, 0, 10000000),
    knob("bleed.nerve", 6500, 0, 10000000),
    knob("bleed.brain", 2500, 0, 10000000),
    knob("bleed.lung", 8000, 0, 10000000),
    knob("bleed.gut", 6000, 0, 10000000),
    // (slice 4: the liver and the spleen, heavy bleeders, ml/s a voxel)
    knob("bleed.liver", 40000, 0, 10000000),
    knob("bleed.spleen", 40000, 0, 10000000),
    knob("bleed.heart", 1400000, 0, 100000000),
    knob("bleed.artery_neck", 520000, 0, 100000000),
    knob("bleed.artery_trunk", 520000, 0, 100000000),
    knob("bleed.artery_arm", 170000, 0, 100000000),
    knob("bleed.artery_forearm", 160000, 0, 100000000),
    knob("bleed.artery_thigh", 250000, 0, 100000000),
    knob("bleed.artery_shin", 180000, 0, 100000000),
    knob("bleed.crush_pm", 300000, 0, 1000000),
    // blood, slice 2 (`bandage.rs`): how fast a muscle wound's drain falls
    // by clotting at an ordinary figure (µl/s a second), the bounds the
    // clone's clotting figure is rolled in (per mille), and how long blood
    // takes to return to a whole body once nothing drains (ms)
    knob("bleed.clot_ul_s2", 540000, 0, 100000000),
    knob("bleed.clot_min_pm", 700000, 500000, 2000000),
    knob("bleed.clot_max_pm", 1400000, 500000, 2000000),
    knob("bleed.refill_ms", 240000000, 0, 3600000000),
    // a wrap's time with two hands (ms), × this with one (per mille), and
    // the walk while wrapping (per mille of the walk; the browser's)
    knob("bandage.wrap_ms", 2500000, 0, 60000000),
    knob("bandage.one_hand_pm", 1600000, 1000000, 5000000),
    knob("bandage.walk_pm", 400000, 0, 1000000),
    // (the readout and bodies, slice 5: `strap.rs`) an armour piece taken
    // off or put on, ms (a pair together; × `bandage.one_hand_pm` with one
    // working hand, as a one-handed wrap)
    knob("armour.strap_ms", 2000000, 0, 60000000),
    // (armour, finished) how long a place on a stand stays empty before a
    // new piece hangs there (ms; 0: never), while its body does not wear
    // that piece of that suit; the share of a strapped piece's voxels one
    // blow must take off or push in to cut its straps (per mille); the
    // blunt blow, in whole units of momentum per 1000 of the piece's
    // voxels, plate must meet to knock the piece it meets loose (0: never;
    // a charged mace carries about 1960, a light one 140: it knocks off a
    // light plate helmet, 275 voxels, or a vambrace, not a heavy helmet,
    // 654, or a cuirass)
    knob("armour.refill_ms", 60000000, 0, 3600000000),
    knob("armour.knock_pm", 150000, 0, 1000000),
    knob("armour.knock_units", 5000000, 0, 100000000),
    // read by the browser only: the clone wraps a wound that drains past
    // this (µl/s), once the player is this far (mm), and after a blow
    // interrupts it waits this long before trying again (ms)
    knob("clone.wrap_ul_s", 20000000, 0, 10000000000),
    knob("clone.wrap_range_mm", 3000000, 0, 20000000),
    knob("clone.wrap_retry_ms", 2000000, 0, 60000000),
    // blood, slice 3 (`pain.rs`): a blow's pain per voxel removed or
    // crushed (flesh, nerve, bone), per bruise and per level of a bone
    // newly broken, and the most pain there is; it halves every fade_ms;
    // open wounds ache by `ache` a ml/s; a blow of `flinch` (or bone)
    // flinches for flinch_ms; wear starts past `threshold` × grit and is
    // whole `wear_span` past it, taking push_pm of the push and grip; grit
    // grows grit_grow_ppm of the pain past it, to grit_max_pm, the clone's
    // rolled in grit_min/top_pm; a wrap eases `wrap`. The browser's: the
    // aim's shake at full wear (mrad) and the recovery's stretch (per mille)
    knob("pain.flesh", 30000, 0, 10000000),
    knob("pain.nerve", 80000, 0, 10000000),
    knob("pain.bone", 120000, 0, 10000000),
    knob("pain.bruise", 5000, 0, 10000000),
    knob("pain.break", 400000, 0, 10000000),
    knob("pain.most", 2000000, 0, 100000000),
    knob("pain.fade_ms", 8000000, 0, 600000000),
    knob("pain.ache", 2000, 0, 1000000),
    knob("pain.flinch", 150000, 0, 10000000),
    knob("pain.flinch_ms", 400000, 0, 5000000),
    knob("pain.threshold", 300000, 0, 10000000),
    knob("pain.wear_span", 600000, 1000, 10000000),
    knob("pain.push_pm", 350000, 0, 1000000),
    knob("pain.grit_grow_ppm", 200000, 0, 10000000),
    knob("pain.grit_max_pm", 2500000, 500000, 3000000),
    knob("pain.grit_min_pm", 700000, 500000, 3000000),
    knob("pain.grit_top_pm", 1400000, 500000, 3000000),
    knob("pain.wrap", 150000, 0, 10000000),
    knob("pain.aim_mrad", 60000, 0, 1000000),
    knob("pain.recovery_pm", 500000, 0, 5000000),
    // (fix-ups, call 5) a rib newly broken hurts this much, and each broken
    // rib keeps an ache of this much under the pain
    knob("pain.rib", 150000, 0, 10000000),
    knob("pain.rib_ache", 60000, 0, 10000000),
    // adrenaline: a surge's length (ms), its push, grip and pace (per mille
    // over 1000), and the crash after it (ms; the browser's: wind to none)
    knob("adren.surge_ms", 6000000, 0, 60000000),
    knob("adren.boost_pm", 150000, 0, 1000000),
    knob("adren.crash_ms", 8000000, 0, 60000000),
    // blood, slice 4 (`organs.rs`): a retching wave's length and how often
    // one comes from the stomach and from the intestines (ms); both lungs
    // below this share of their spawn (per mille) stop the breath, which
    // faints at faint_ms and kills at dead_ms; a cut opening this many
    // intestine voxels spills them
    knob("retch.ms", 1500000, 0, 30000000),
    knob("retch.stomach_every_ms", 6000000, 100000, 120000000),
    knob("retch.intestine_every_ms", 12000000, 100000, 120000000),
    knob("breath.lung_pm", 300000, 0, 1000000),
    knob("breath.faint_ms", 8000000, 0, 120000000),
    knob("breath.dead_ms", 15000000, 0, 120000000),
    knob("spill.voxels", 3000, 1000, 1000000), // (expressive gibs, Ed 2026-12-17: 6 to 3, so a round through the gut spills it)
    // items as matter, slice 2a: what a meeting of weapons does to their
    // voxels (`wear`): below the floor (thousandths of momentum) nothing;
    // a voxel's threshold is its material's yield × hold_pm, an edge's or
    // point's thin_pm of that, lowered step_pm a mark level; at mark_pm of
    // it the mark rises; an edge cuts at keen_n_pm a level marked; a blow
    // through a broken item spends through_pm of itself a voxel cut; a
    // stub shorter than hold_mm past the grip is let go
    knob("wear.floor", 40000, 0, 10000000),
    knob("wear.hold_pm", 16000, 1, 100000),
    knob("wear.thin_pm", 300, 1, 1000),
    knob("wear.mark_pm", 330, 1, 1000),
    knob("wear.step_pm", 100, 0, 330),
    knob("wear.keen_1_pm", 850, 0, 1000),
    knob("wear.keen_2_pm", 650, 0, 1000),
    knob("wear.keen_3_pm", 400, 0, 1000),
    knob("wear.through_pm", 100, 0, 1000),
    knob("wear.hold_mm", 100000, 0, 1000000),
    // how fast what breaks off flies with the blow, thousandths of mm/s
    knob("wear.debris_mm_s", 2000000, 0, 20000000),
    // (slice 2b) what a meeting with stone puts on a weapon, per mille of
    // what it brought: stone gives nothing back, a weapon does
    knob("wear.stone_pm", 1500, 0, 100000),
    // (fix 8, 2026-12-09) a swing's blow on a wall or the floor: it stops
    // there when at least glance_pm of its speed goes into the surface,
    // else it glances along it and goes on; its mark (a scratch, a dent, a
    // scrape) is mark_mm long for each m/s it came in with (drawn by the
    // page only); a weapon leaned on a wall sends its stone line at most
    // every live_ms (the stone lines' limit is kept for the blows)
    knob("wall.glance_pm", 350, 0, 1000),
    knob("wall.mark_mm", 25, 0, 100),
    knob("wall.live_ms", 250, 0, 5000),
    // weapon damage, slice 4: a thin blade snaps across at one blunt blow
    // (a mace on a rapier). A struck row of a blade whose metal voxels are
    // all at most snap_fill_mm thick snaps when the blow is at least
    // snap × the sum of their thicknesses squared (mm², its bending
    // strength; thousandths of momentum), less a mark step for its worst
    // mark: an épée at 150, a rapier at 600, a broadsword at 2700 units.
    knob("wear.snap", 150000, 0, 100000000),
    knob("wear.snap_fill_mm", 6, 0, 20),
    // weapon damage, slice 4: bone met by an edge or a point marks it at
    // this share of the blow's momentum where it met, bone leading blunt
    knob("wear.bone_pm", 800, 0, 10000),
    // weapon damage, slice 7: the whetstone and the anvil. A honed edge
    // cuts at honed_pm of its material's keenness; honing takes hone_ms of
    // U held, the anvil mend_ms of E within anvil_reach_mm of it
    knob("wear.honed_pm", 1250, 1000, 3000),
    knob("wear.hone_ms", 3000, 0, 60000),
    knob("wear.mend_ms", 4000, 0, 60000),
    knob("wear.anvil_reach_mm", 1600, 0, 10000),
    // items as matter, slice 3a-2: armour in a blow. An edge cleaves a worn
    // voxel at its shear yield × edge_pm (else it is turned, and goes on as
    // a blunt bar of bar_area); a blunt blow dents it at its impact yield ×
    // dent_pm (half that once dented) and tears it at tear_pm of that; a
    // blow short of these marks it from mark_pm of them; a point passes at
    // its shear yield × the material's point_pm. burden_pm: the worn
    // armour's weight in the walk's burden (as a shield's 250), its grams a
    // voxel by stuff
    knob("armour.edge_pm", 5500, 0, 1000000),
    knob("armour.dent_pm", 1500, 0, 1000000),
    knob("armour.tear_pm", 6000, 1000, 100000),
    knob("armour.mark_pm", 300, 0, 1000),
    knob("armour.bar_area", 5000000, 0, 100000000),
    knob("armour.burden_pm", 250, 0, 1000),
    // (inventory, slice 4) what is carried on the body's places and in its
    // pack weighs on the feet at this share of its weight, as worn armour
    knob("gear.burden_pm", 250, 0, 1000),
    // heavy plate's two layers: × heavy_pm what an edge or a point needs,
    // × heavy_dent_pm what a blunt blow needs
    knob("armour.heavy_pm", 2000, 1000, 10000),
    knob("armour.heavy_dent_pm", 1500, 1000, 10000),
    // (the owner's spear through plate) a spear's point, fully charged, in
    // both hands, its point fresh, needs lance_pm of what any point needs
    // against plate (steel armour)
    knob("armour.lance_pm", 275, 1, 1000),
    // (deeper cuts, slice 3) an edge with this share of soft stuff's gate
    // (cloth, leather, padding) gets through it, keeping soft_keep_pm of
    // what is left: an uncharged light opens little more than the skin
    knob("armour.soft_slip_pm", 350, 0, 1000),
    knob("armour.soft_keep_pm", 400, 0, 1000),
    knob("armour.plate_g", 4600, 0, 1000000),
    knob("armour.mail_g", 5000, 0, 1000000),
    knob("armour.cloth_g", 1250, 0, 1000000),
    // (Shellshock: power armour) what a voxel of its ceramic face (6 mm)
    // and of its aramid backing (8 mm) weighs, mg; and how far round where
    // a round meets the ceramic it shatters (mm, thousandths), cracking a
    // ring as far again
    knob("armour.ceramic_g", 6000, 0, 1000000),
    knob("armour.aramid_g", 4600, 0, 1000000),
    knob("armour.shatter_mm", 45000, 0, 500000),
    // the bow (ranged, part 1, slice 1). The speed factor: above this
    // speed (thousandths of a mm/s, as clone.walk_mm_s) a contact's force
    // is its momentum × speed ÷ this (a fast thing's force grows as its
    // energy does); at or below it, × 1. Set above the fastest any melee
    // contact reaches, so no melee blow changes
    knob("force.fast_mm_s", 40000000, 1000000, 1000000000),
    // the draw: a full draw of a bow whose draw weight is the body's
    // muscle (ms), the least a full draw takes (ms); under the draw weight
    // × reach_pm a body never draws fully (per mille); the next arrow is
    // nocked after nock_ms; the least share of a full draw that looses
    // (per mille); a point this many voxels deep stays in
    knob("shot.draw_ms", 900000, 1000, 10000000),
    knob("shot.draw_min_ms", 500000, 0, 10000000),
    knob("shot.reach_pm", 700, 1, 1000),
    knob("shot.nock_ms", 600000, 0, 10000000),
    knob("shot.least_pm", 250, 0, 1000),
    knob("shot.stick_voxels", 2000, 0, 50000),
    // (slice 2, armour and shields) against armour or a shield an arrow
    // puts in the cosine of its angle off square (per mille) and skids
    // under skid_pm; against plate its point needs plate_pm of what any
    // point needs (as armour.lance_pm for the charged spear); through a
    // shield's board its head goes on at most through_mm (a hand's width)
    knob("shot.skid_pm", 500, 0, 1000),
    knob("shot.plate_pm", 175, 1, 1000),
    knob("shot.through_mm", 100000, 0, 1000000),
    // (slice 2, head shots, the owner's "a + c") an arrow's point needs
    // skull_pm of the skull's shear yield (the head's bone only: a 20 mm
    // voxel of skull stands for a few mm of bone); each brain voxel an
    // arrow bores counts as brain (thousandths) toward its loss: it crushes
    // that many less one of the intact brain round its track (a wound
    // channel)
    knob("shot.skull_pm", 450, 1, 1000),
    knob("shot.brain", 3000, 1000, 10000),
    // read by the browser only: the drag, the speed a 30 g arrow loses
    // over a metre, in thousandths of a per mille (1270: 1.27 per mille,
    // about 3 % over the room's 24 m; a heavier arrow loses less, as
    // speed² ÷ mass); the wind a second a full draw held costs a body whose
    // muscle is the draw weight (thousandths of the body's store; more for
    // a weaker one); the hit mark painted where the arrow would land (0
    // off)
    knob("shot.drag_pm", 1270, 0, 1000000),
    knob("shot.hold_wind", 40000, 0, 1000000),
    knob("shot.mark", 1000, 0, 1000),
    // read by the browser only (slice 1b, the draw seen): the streak behind
    // an arrow in flight, its length (mm) and how long it fades once the
    // arrow stops (ms); a let-down from full draw eases the string forward
    // over letdown_ms; the loose's kick lasts recoil_ms; held at its most
    // past tremble_ms the hands tremble
    knob("shot.streak_mm", 400000, 0, 5000000),
    knob("shot.streak_ms", 40000, 0, 2000000),
    knob("shot.letdown_ms", 400000, 0, 5000000),
    knob("shot.recoil_ms", 250000, 0, 5000000),
    knob("shot.tremble_ms", 2000000, 0, 60000000),
    // (firearms, ranged part 3, slice 1) a round in matter: each voxel it
    // bores takes tissue_drag_pm per mille of its speed (× the tissue's
    // density over muscle's; above force.fast_mm_s only), and the energy
    // it loses tears the tissue round its track, a voxel crushed for each
    // cavity_j joules (thousandths), the tearing growing to its whole over
    // the first neck_mm of the track (a small entry, a wider way on); a
    // round's point needs plate_pm of what any point needs against plate
    // (a round nose, not a bodkin); a reload takes reload_ms
    knob("shot.tissue_drag_pm", 60, 0, 1000),
    knob("shot.cavity_j", 10000, 1, 10000000),
    knob("shot.neck_mm", 60000, 0, 1000000),
    knob("gun.plate_pm", 500, 1, 10000),
    knob("gun.reload_ms", 2000000, 0, 20000000),
    // (realistic guns) a hollow point's drag in flesh, per mille of the
    // plain round's; the head's tearing cost, per mille; the exit's share
    // of what it leaves with
    knob("gun.hollow_pm", 2000, 0, 10000),
    knob("shot.head_cavity_pm", 250, 1, 10000),
    knob("shot.exit_pm", 150, 0, 1000),
    // (firearms, slice 2: rounds and the place) what a round spends boring
    // a millimetre into a block, mJ for each kg/m³ of its material's
    // density, by its class (a 600 kg/m³ timber: 3.6 J a mm; a 2400 kg/m³
    // cobble: 48); a ricochet off stone: at most this cosine (per mille)
    // between the flight and the face's normal, keeping this share of its
    // speed
    // (bullet bites, 2026-12-18) earth stiffer: 1000 let a rifle round bore
    // 2.5 m into packed earth; at 6000 it is ~0.4 m, a pistol's ~50 mm
    knob("shot.earth_mj", 6000, 1, 1000000),
    knob("shot.timber_mj", 6000, 1, 1000000),
    knob("shot.stone_mj", 20000, 1, 1000000),
    knob("shot.ricochet_cos_pm", 340, 0, 1000),
    knob("shot.ricochet_keep_pm", 600, 0, 1000),
    // (slice 2, bone shatters) the fragments of the first bone a round
    // breaks: how many, and what they tear, per mille of what the bone took
    // from the round (over 1000: the bone's own mass flung on)
    knob("shot.fragments", 4, 0, 8),
    knob("shot.fragment_pm", 2000, 0, 10000),
    // (slice 3, lodged) an arrow in a body hinders the part it is in: in a
    // thigh or shin the body walks at leg_pm of its pace with no run or
    // dash, both legs half that again (the browser's); in an upper arm or
    // forearm that hand's blows start at arm_pm of their force and its
    // guard holds arm_pm of its load; pulling one out takes pull_ms
    knob("lodged.leg_pm", 600, 0, 1000),
    knob("lodged.arm_pm", 600, 0, 1000),
    knob("lodged.pull_ms", 1500000, 0, 10000000),
    // (throwing, ranged part 2, slice 1) the throwing arc the arm drives a
    // thrown thing along (mm; with the arm's push and the thing's mass it
    // sets how fast it leaves the hand: tuned so a default body throws the
    // dagger about 18 m/s and the sword 11); a full wind-up's time (ms);
    // the least share of a full wind-up that throws (per mille)
    knob("throw.arc_mm", 2000000, 0, 10000000),
    knob("throw.windup_ms", 600000, 1000, 10000000),
    knob("throw.least_pm", 250, 0, 1000),
    // read by the browser only, a test aid: the clone fights as ever (0),
    // stands still (1000) or walks at you and never strikes (2000)
    knob("clone.aid", 0, 0, 2000),
    // (the bow, slice 4: the clone and the bow, the browser's Archer) on or
    // off; its aim's spread (mrad, each of yaw and pitch); the distances it
    // keeps with a bow in hand (inside near it changes over to its stowed
    // weapon); how far to each side it weaves closing on your bow
    knob("clone.archer", 1000, 0, 1000),
    knob("clone.aim_mrad", 25000, 0, 500000),
    knob("clone.bow_near_mm", 5000000, 0, 24000000),
    knob("clone.bow_far_mm", 12000000, 0, 24000000),
    knob("clone.weave_mm", 1500000, 0, 6000000),
    // (throwing, slice 2: the clone throws, the browser's Thrower) on or
    // off; the distances you must be off for it to throw (never nearer
    // than near), and how long you must keep there (keeping away) first
    knob("clone.throw", 1000, 0, 1000),
    knob("clone.throw_near_mm", 4000000, 0, 24000000),
    knob("clone.throw_far_mm", 10000000, 0, 24000000),
    knob("clone.throw_wait_ms", 1500000, 0, 20000000),
    // (the arena, slice 1) the most a body's reported place may rise
    // between two reports: a jump's height with room, and a stair run up
    // (mm, mm/s); past it the server holds it under (`place::hold`)
    knob("place.rise_mm", 1300000, 0, 20000000),
    knob("place.rise_mm_s", 6000000, 0, 100000000),
    // (deathmatch, slice 3: `dm.rs`) a page gone: how long its body stands
    // before it falls as a corpse (ms); how far back a blow's target is
    // looked for, at most (ms, Blocks' MAX_REWIND_MS), and how far behind
    // real time a page draws the others (ms); the fastest a body's reported
    // place may move (mm/s, a dash's 12.5 m/s with room) and the slack
    // allowed a move and a blow's target (mm)
    knob("dm.leave_ms", 5000000, 0, 120000000),
    knob("dm.rewind_ms", 450000, 0, 2000000),
    knob("dm.interp_ms", 100000, 0, 1000000),
    // (faster networking) the least a page draws the others behind: it
    // draws them as far behind as their poses' recent unevenness needs,
    // from this up to `dm.interp_ms` (ms; set it to `dm.interp_ms` for a
    // fixed delay)
    knob("dm.interp_min_ms", 70000, 0, 1000000),
    // Leave two seats free for arrivals in a solo match by default.
    // Operators can still choose any cap from zero to fifteen.
    knob("dm.bots", crate::dm::DEFAULT_BOTS * 1000, 0, 15000),
    // (16 fighters, Ed 2026-12-21) the seats a match offers, humans and
    // bots together (2 up to 16)
    knob("dm.seats", crate::dm::DEFAULT_SEATS * 1000, 2000, 16000),
    knob("dm.move_mm_s", 14000000, 0, 100000000),
    knob("dm.slack_mm", 1500000, 0, 20000000),
    // (rules as data, slice 3: `dm::Match::check_blow`) a blow's target is
    // looked for where it was when the attacker saw it: the most of the
    // attacker's round trip counted (ms); how long before that view its
    // path is looked along (ms, the round trip's and the relay's jitter);
    // how near its path the place the blow names must be (mm)
    knob("dm.lag_ms", 250000, 0, 2000000),
    knob("dm.band_ms", 100000, 0, 1000000),
    knob("dm.blow_slack_mm", 500000, 0, 20000000),
    // (rules as data, slice 6: `heat.rs`) the spawn points' heat: how long
    // it takes to halve (s); what a death there weighs, and a body swinging
    // near, against what the spawn choice gives one (times)
    knob("dm.heat_half_s", 10000, 0, 600000),
    knob("dm.heat_death", 3000, 0, 20000),
    knob("dm.heat_fight", 2000, 0, 20000),
    // (solid bodies, slice 1: the page's Move.part) the default body's
    // radius (mm; a build's is this × the root of its weight over the
    // default's, held near it); how fast bodies already overlapped (a spawn,
    // a teleport) are eased apart (mm/s)
    knob("body.radius_mm", 250, 100, 600),
    knob("body.ease_mm_s", 1500, 0, 20000),
    // (solid bodies, slice 2: `push.rs`, the page's Move.shove) the share
    // of a blow's momentum that shoves the body it lands on (per mille;
    // more than all of it: the body's own stumble back), a parry's share,
    // how fast the shove is lost on sure footing (mm/s², × the feet's
    // grip; none in the air), and how fast a shield's shove or a clicked
    // two-handed thrust brings its striker's weight in behind it (mm/s)
    knob("push.blow_pm", 6000, 0, 50000),
    knob("push.parry_pm", 1500, 0, 50000),
    knob("push.drag_mm_s2", 3000, 100, 100000),
    knob("push.behind_mm_s", 300, 0, 10000),
    // (solid bodies, slice 4: balance, `push::balance_mm_s`) the shove a
    // default body takes standing firm on sure footing (mm/s); how much its
    // mass and muscle over the default's raise it (exponents, per mille);
    // one standing leg's share (per mille); how much a poor grip lowers it
    // (the grip's exponent, per mille); its share mid-swing, mid-step,
    // mid-dash, and crouched (per mille)
    knob("balance.base_mm_s", 4200, 0, 50000),
    knob("balance.mass_pm", 500, 0, 3000),
    knob("balance.muscle_pm", 250, 0, 3000),
    knob("balance.leg_pm", 450, 0, 1000),
    knob("balance.footing_pm", 600, 0, 3000),
    knob("balance.swing_pm", 600, 0, 3000),
    knob("balance.step_pm", 850, 0, 3000),
    knob("balance.dash_pm", 400, 0, 3000),
    knob("balance.low_pm", 1300, 0, 3000),
    // (solid bodies, slice 3: whatever meets first, `strike::whole` and
    // `strike::flat_on`, the page's Cut.whole) a swing meets with its grip
    // too, and with the forearm behind it: the forearm's length (mm, 0:
    // none) and half thickness (mm), the grip's half thickness (mm); and a
    // blade whose edge is turned more than this from its way lands with
    // its flat (degrees)
    knob("meet.forearm_mm", 260, 0, 600),
    knob("meet.forearm_half_mm", 40, 0, 100),
    knob("meet.grip_half_mm", 15, 0, 100),
    knob("meet.flat_deg", 45, 0, 90),
    // (deathmatch, slice 5: the match, `dm.rs`) its length (s) and the
    // kills that end it sooner (0: none); how long after a body's last hurt
    // its death is still credited (s); how long the dead wait to come back
    // (s); how long the final scoreboard shows before a fresh arena (s)
    knob("dm.match_s", 600000, 0, 7200000),
    knob("dm.kills", 15000, 0, 1000000),
    knob("dm.credit_s", 5000, 0, 120000),
    knob("dm.respawn_s", 4000, 0, 120000),
    knob("dm.end_s", 20000, 0, 600000),
    // (the arena, slice 2: falls, `fall.rs`) the drop a sound pair of legs
    // takes by bending, unhurt (mm); how much of a falling body's momentum
    // lands on the part that touches (per mille); the contact area of the
    // place's face, as a weapon zone's; how far from its landing a fall can
    // have begun (mm), for the highest it can have fallen from
    knob("fall.give_mm", 2400000, 0, 20000000),
    knob("fall.blow_pm", 50000, 0, 1000000),
    knob("fall.area", 1900000, 0, 10000000),
    knob("fall.reach_mm", 6000000, 0, 32000000),
    // (the tower greybox, Ed 2026-12-17: falls from any real height are
    // devastating) from this drop (mm, about five storeys) the body comes
    // down head first after the landing's own blow, the same blow again on
    // the head; from this one it is struck from every side, front, back and
    // head (a burst of gibs)
    knob("fall.lethal_mm", 15000000, 0, 1000000000),
    knob("fall.burst_mm", 40000000, 0, 1000000000),
    // the speed down a body can reach in the air (mm/s: the page's Move
    // eases toward 55 m/s, `Move.C.TERMINAL`): a landing's blow is no
    // faster than this, however far it fell
    knob("fall.terminal_mm_s", 55000000, 0, 1000000000),
    // (rules as data, slice 2: the server judges falls, `falls.rs`) feet
    // this close over what holds them are on it (mm); a shove this long
    // before a body left its ground sent it off its feet (ms); a test aid:
    // the page sends its own judgment of each fall too (`fallcheck`), set
    // beside the server's on the server's output (1 on)
    knob("fall.air_mm", 60000, 0, 2000000),
    knob("fall.push_ms", 400000, 0, 10000000),
    knob("fall.check", 0, 0, 1000),
    // (the readout and bodies, slice 1: ragdolls, read by the browser only)
    // a bone meeting a block faster than this lands (mm/s); at most one
    // landing a body this often (ms); the share of a walker's speed a body
    // it pushes takes, and of a blow's momentum left a ragdoll takes (per
    // mille); the most ragdolls moving at once; how fast a joint's spin
    // dies (per s); the solver's passes and steps (per s); how fast water
    // brings a body to its flow (per s)
    knob("rag.blow_speed", 3000000, 0, 50000000),
    knob("rag.land_ms", 300000, 0, 5000000),
    knob("rag.push_share", 500000, 0, 1000000),
    knob("rag.blow_share", 1000000, 0, 5000000),
    knob("rag.awake_max", 6000, 0, 64000),
    knob("rag.joint_damp", 6000, 0, 100000),
    knob("rag.iterations", 6000, 1000, 32000),
    knob("rag.step_hz", 120000, 30000, 1000000),
    knob("rag.water_drag", 2000, 0, 100000),
    // (deathmatch, slice 6: many corpses made cheap) how long a corpse lies
    // asleep before it is frozen: drawn as it lies, its shadow kept with the
    // place's, no per-frame work until something wakes it (ms; 0 never)
    knob("rag.freeze_ms", 2000000, 0, 60000000),
    // (bodies, slice 1: going limp, `blood::wake`) how long a bad fall
    // leaves a body limp before it rises (ms, the browser's); a blunt blow
    // on the head knocks it out when the skull bone it crushes plus
    // `down.ko_brain` for each brain voxel passes `down.ko` (voxels); out
    // for `down.ko_ms` at the line, up to `down.ko_most_ms` at twice it;
    // a breath faint wakes this long after the breath is back (ms)
    knob("down.fall_ms", 600000, 0, 10000000),
    knob("down.ko", 10000, 1000, 1000000),
    knob("down.ko_brain", 5000, 0, 100000),
    // (fix-ups, call 5) with the skull cracked or crushed the line is this
    // share of `down.ko` (thousandths of a thousandth)
    knob("down.ko_cracked_pm", 400000, 1000, 1000000),
    knob("down.ko_ms", 3000000, 0, 60000000),
    knob("down.ko_most_ms", 12000000, 0, 120000000),
    knob("down.wake_ms", 4000000, 0, 60000000),
    // (bodies, slice 2: down and up, the browser's) how long lying down at
    // will leaves a body limp before it is down (ms); a rise's time (ms)
    // × (1 + the pain's wear), plus `rise.wind_pm` gasping or woozy, at
    // most × `rise.most_pm`; the wind a rise spends; a roll's time (ms) and
    // way (mm); the crawl's pace (mm/s)
    knob("down.lie_ms", 900000, 0, 10000000),
    knob("rise.ms", 1200000, 0, 20000000),
    knob("rise.wind_pm", 1000000, 0, 10000000),
    knob("rise.most_pm", 3000000, 1000000, 20000000),
    knob("rise.wind", 180000, 0, 1000000),
    knob("roll.ms", 500000, 100000, 5000000),
    knob("roll.mm", 700000, 0, 3000000),
    knob("crawl.speed_mm_s", 250000, 0, 2000000),
    // (the server's) the ground blow's force, per mille of the light's
    // (it swings from the ground: no legs or waist behind it)
    knob("ground.blow_pm", 500000, 0, 1000000),
    // (the server's) a clicked blow on a body down on the floor (lying,
    // limp, crawling, rolling, rising, or out cold), per mille: the floor
    // backs it, it cannot give with the blow
    knob("down.struck_pm", 1300000, 1000000, 3000000),
    // (deeper cuts, slice 4, the server's) below the default muscle, a
    // clicked cut's or blunt blow's drive is (muscle / 1000) to this / 1000:
    // 500 = √ (a slight arm loses less), 1000 = the muscle figure itself; at
    // or above 1000 it is the figure (the owner: strong bodies as today);
    // thrusts keep the figure
    knob("build.blow_exp_pm", 500, 0, 2000),
    // fix-ups, call 2 (the server's): every foot row's stomp × this, per
    // mille (`stomp::FEET`)
    knob("stomp.force_pm", 1000, 0, 5000),
    // (beasts, slice 3) every bite's blow × this, per mille (`bite::TEETH`)
    knob("bite.force_pm", 1000, 0, 5000),
    // (the arena, slice 3: the clone on the place, the browser's Nav) its
    // way over the place on or off; how far above you a place must be to be
    // high ground for its bow (mm); how much less blood than you (per mille)
    // makes it count itself losing, when it will drop past what its legs
    // take to get at you below; how long it keeps behind cover from your
    // bow before it moves on to the next (ms)
    knob("clone.nav", 1000, 0, 1000),
    knob("clone.high_mm", 1500000, 0, 10000000),
    knob("clone.losing_pm", 150000, 0, 1000000),
    knob("clone.cover_ms", 1500000, 0, 20000000),
    // (Shellshock's keep) whether the bots go up it to shoot from its
    // windows and its roof
    knob("clone.vantage", 1000, 0, 1000),
    // (the arena, slices 4-5: weapons meet matter, pieces fall, `matter.rs`)
    // how much of a falling piece's momentum lands on a body under it (per
    // mille, as `fall.blow_pm` for a falling body); how far from a body's
    // middle a block its weapon met may be (mm: past it the meeting marks
    // the weapon, not the block)
    knob("matter.blow_pm", 100000, 0, 1000000),
    knob("matter.reach_mm", 3000000, 0, 10000000),
    // (hazards, slice 1: spikes, `fall.rs`) how much of the legs' give is
    // left on points (per mille: a foot cannot spread onto them); a
    // point's contact area, as a weapon zone's; the most points a landing
    // is divided over (the body rests on a few)
    knob("spikes.give_pm", 250000, 0, 1000000),
    knob("spikes.area", 45000, 1000, 10000000),
    knob("spikes.most", 16000, 1000, 64000),
    // (spikes that kill, 2026-12-09) the whole units each spike's strike
    // starts with, whatever the fall: enough that nothing stops it (the
    // body's weight carries it down the spike through plate and bone)
    knob("spikes.units", 1000000000, 0, 2000000000000),
    // (hazards, slice 2: water and ice, `water.rs` and the browser's Water)
    // how fast a basin's level moves when the sluice moves (mm/s); how much
    // of a fall each metre of water over the landing takes (per mille of a
    // metre); how deep the water over a body's feet must be for the server
    // to take its head as under (mm)
    knob("water.fill_mm_s", 50000, 1000, 10000000),
    knob("water.catch_pm", 3000000, 0, 20000000),
    knob("water.under_mm", 300000, 0, 3000000),
    // the breath a body holds (ml, by the share of its lungs intact): room
    // without weight. The voxel body's tissues are denser than flesh (its
    // skin a 20 mm shell); this is set so the default body, bare with its
    // sword and shield, floats, just
    knob("water.air_ml", 9000000, 0, 40000000),
    // the speed a body keeps wading with the water at its chest, and walking
    // the bottom with it over its head (per mille of its step); a swimmer's
    // most speed (per mille of the run); how fast a sinking body goes down
    // (mm/s); how deep a floating body's feet hang under the surface (mm);
    // the share of the current a body standing chest deep is pushed by (per
    // mille; a floating body the whole of it)
    knob("water.wade_pm", 400000, 0, 1000000),
    knob("water.bottom_pm", 250000, 0, 1000000),
    knob("water.swim_pm", 180000, 0, 1000000),
    knob("water.sink_mm_s", 800000, 0, 10000000),
    knob("water.float_mm", 1350000, 0, 3000000),
    knob("water.push_pm", 400000, 0, 1000000),
    // a swing's times with the shoulders under (per mille: 1000 as dry);
    // the speed an arrow or a thrown thing keeps entering water (per mille)
    knob("water.drag_pm", 2000000, 1000000, 10000000),
    knob("water.arrow_pm", 150000, 0, 1000000),
    // (bodies, slice 3) read by the browser only: how long blood in the
    // water takes to fade (s, to e⁻¹), and how many drops redden a metre
    // of depth by two-thirds (the water's tint, Dye)
    // (weather, slice 1: the grid's water, `grid.rs` and the browser's
    // Grid) the push of a top's difference on a stack's outflow a step
    // (per mille), what of its outflow it keeps from step to step (per
    // mille), the film too thin to run (µm), how fast water soaks into
    // grass and earth (mm a minute; stone, flag, iron and timber never),
    // and the test aid's pour (litres). (Slice 1b) a film thinner than
    // `dry_um` dries away within a second; a stack at rest starts to run
    // only toward a top lower than its own by more than `still_um`, so a
    // pool comes to rest and sleeps.
    knob("water.flow_pm", 250000, 0, 1000000),
    knob("water.keep_pm", 900000, 0, 990000),
    knob("water.film_um", 8000000, 0, 20000000),
    knob("water.dry_um", 6000000, 0, 20000000),
    knob("water.still_um", 200000, 0, 5000000),
    knob("water.soak_grass_mm_min", 2000, 0, 1000000),
    knob("water.soak_earth_mm_min", 1000, 0, 1000000),
    knob("water.pour_l", 50000, 1000, 2000000),
    // (weather, slice 2: rain) what seeps from a puddle on any floor (into
    // its joints and the air: mm a minute, as the soak); the rain each
    // hollow gathers at full strength (litres a minute: the runoff of the
    // square round it), the side of that square (m, even) and the water its
    // puddle holds at full strength (litres; fed while it holds less); the share of
    // a fire open to the rain (a burning block, a torch held or lying, a
    // body aflame) put out each second at full strength (per mille). Read
    // by the browser only: what is seen through at full strength (m), the
    // share of a noise's reach the rain's own noise takes at full strength
    // (per mille: the clone's ears), what soaked cloth and padding weigh
    // more (per mille of dry), and how long a body takes to soak through
    // under full rain and to dry again (s)
    knob("water.seep_mm_min", 500, 0, 1000000),
    // (Shellshock lag, Ed 2026-12-17: rain no longer fills the hollows
    // with puddles, which kept the water grid busy all match; 0 = off, the
    // rest of the rain stays)
    knob("rain.hollow_l_min", 0, 0, 1000000),
    knob("rain.hollow_m", 12000, 2000, 128000),
    knob("rain.puddle_l", 1000, 0, 1000000),
    // (fix 9) the water a `catch`'s pool holds at full rain (litres ×
    // 1000): the ring's stepped floor gathers its square's rain into one
    // pool in the middle
    knob("rain.pool_l", 60000, 0, 10000000),
    knob("rain.fire_out_pm", 150000, 0, 1000000),
    knob("rain.sight_m", 40000, 1000, 1000000),
    knob("rain.mask_pm", 500000, 0, 1000000),
    knob("rain.cloth_wet_pm", 800000, 0, 3000000),
    knob("rain.wet_s", 60000, 1000, 3600000),
    knob("rain.dry_s", 600000, 1000, 36000000),
    // (weather, slice 3: snow) the snow fallen on open ground a minute at
    // full strength (mm: the grid's rule), the most that lies (mm), the
    // share of loose snow a foot or a body leaves as packed (per mille), the
    // most a blow knocks out at its middle (mm), what a fire melts a minute
    // at its middle (mm) and how far round it (mm), and the water melted
    // snow leaves (per mille of its depth). Read by the browser only: what
    // is seen through in a full snowfall (m), the share of a noise's reach
    // the snow takes (per mille: falling and lying, the clone's ears), the
    // depth of loose snow that slows a step by `snow.slow_pm` (mm: about the
    // shin; deeper slows more, up to half again)
    knob("snow.fall_mm_min", 20000, 0, 1000000),
    knob("snow.most_mm", 500000, 0, 1500000),
    knob("snow.pack_pm", 350000, 0, 1000000),
    knob("snow.bite_mm", 80000, 0, 500000),
    knob("snow.melt_mm_min", 300000, 0, 10000000),
    knob("snow.melt_r_mm", 700000, 0, 3000000),
    knob("snow.water_pm", 150000, 0, 1000000),
    knob("snow.sight_m", 25000, 1000, 1000000),
    knob("snow.mask_pm", 400000, 0, 1000000),
    knob("snow.shin_mm", 400000, 10000, 2000000),
    knob("snow.slow_pm", 450000, 0, 1000000),
    // (weather, slice 4: the weather's wind, `gale.*`, as `wind.*` is a
    // body's breath) the snow drifted into the lee a minute at a full wind
    // (mm: the grid's rule) and the wind's strength under which no snow
    // drifts (per mille). Read by the browser only: the wind's speed at a
    // full strength (mm/s, before its gusts), the gust's speed over which a
    // body is nudged (mm/s) and the share of the speed over it a body of
    // the default weight is nudged at (per mille), and the share of a
    // noise's reach a full wind takes (per mille: the clone's ears)
    knob("gale.drift_mm_min", 40000, 0, 1000000),
    knob("gale.drift_pm", 300000, 0, 999000),
    knob("gale.speed_mm_s", 14000000, 0, 60000000),
    knob("gale.nudge_mm_s", 11000000, 0, 60000000),
    knob("gale.nudge_pm", 40000, 0, 1000000),
    knob("gale.mask_pm", 450000, 0, 1000000),
    // (weather, slice 5: the fog) Read by the browser only (the server keeps
    // the density, the pages how it lies): how fast the fog thins upward
    // over the place's low ground (mm: it keeps 1/e a this much higher), the
    // share it keeps high up (per mille), what a bank's heart adds to it
    // (per mille of the density), how fast the banks drift (per mille of
    // the wind's speed), how much a full wind thins it (per mille), and how
    // damp it leaves open ground (per mille of a soaking: grip and sheen)
    knob("fog.tall_mm", 3000000, 200000, 50000000),
    knob("fog.aloft_pm", 250000, 0, 1000000),
    knob("fog.bank_pm", 2500000, 0, 8000000),
    knob("fog.drift_pm", 350000, 0, 2000000),
    knob("fog.thin_pm", 700000, 0, 1000000),
    knob("fog.damp_pm", 400000, 0, 1000000),
    // (weather, slice 6: cold, `cold.*`; cold.rs) The air: comfort (°C,
    // under it a body loses warmth), a clear day's warmest (16 h) and
    // night's coldest (4 h), and what full rain, snow and fog take from it
    // (°C); a roof brings it this share of the way to comfort (per mille)
    knob("cold.comfort_c", 18000, -20000, 40000),
    knob("cold.day_c", 15000, -40000, 50000),
    knob("cold.night_c", 5000, -40000, 50000),
    knob("cold.rain_c", 5000, 0, 40000),
    knob("cold.snow_c", 14000, 0, 40000),
    knob("cold.fog_c", 3000, 0, 40000),
    knob("cold.roof_pm", 400000, 0, 1000000),
    // the chill a degree under comfort brings a minute (per mille of a
    // deadly chill), more soaked and in a full wind by these shares; the
    // body's own heat, its effort's at full, a fire's a unit and a surge's
    // (per mille a minute)
    knob("cold.loss_pm_min", 9000, 0, 1000000),
    knob("cold.wet_pm", 1000000, 0, 5000000),
    knob("cold.wind_pm", 1500000, 0, 5000000),
    knob("cold.rest_pm_min", 20000, 0, 1000000),
    knob("cold.effort_pm_min", 150000, 0, 2000000),
    knob("cold.fire_pm_min", 500000, 0, 5000000),
    knob("cold.adren_pm_min", 60000, 0, 1000000),
    // what cover keeps in (per mille, worn all over): cloth, mail, plate;
    // soaked cloth loses this share of it, soaked plate this share (over
    // 1000: colder than bare); fat a 1000 over the default; the most kept;
    // the orc's share of the cold felt
    knob("cold.cloth_keep_pm", 450000, 0, 1000000),
    knob("cold.mail_keep_pm", 150000, 0, 1000000),
    knob("cold.plate_keep_pm", 250000, 0, 1000000),
    knob("cold.cloth_wet_pm", 500000, 0, 1000000),
    knob("cold.plate_wet_pm", 1500000, 0, 3000000),
    knob("cold.fat_pm", 200000, 0, 1000000),
    knob("cold.keep_most_pm", 850000, 0, 1000000),
    knob("cold.orc_pm", 600000, 0, 2000000),
    // the stages (per mille of a deadly chill): shivering (and stiff
    // hands), tired and slow, numb and stumbling; the most grip and push
    // lost and the most pain dulled at a deadly chill (per mille)
    knob("cold.shiver_pm", 250000, 0, 999000),
    knob("cold.tired_pm", 500000, 0, 999000),
    knob("cold.numb_pm", 750000, 0, 999000),
    knob("cold.grip_pm", 250000, 0, 1000000),
    knob("cold.numb_pain_pm", 500000, 0, 1000000),
    // Read by the browser only: the wind a full shiver spends a second
    // (whole-body thousandths, as `wind.*_per_s`) and the share of its
    // regain it takes; the wind store and the speed lost at a deadly chill
    // (per mille, from the tired line); the aim's shake at a full shiver
    // (mrad); how often a deadly-cold body stumbles (s, on average); the
    // air under which breath shows (°C)
    knob("cold.shiver_wind_per_s", 12000, 0, 1000000),
    knob("cold.regen_cut_pm", 500000, 0, 1000000),
    knob("cold.wind_cut_pm", 400000, 0, 1000000),
    knob("cold.slow_pm", 250000, 0, 1000000),
    knob("cold.aim_mrad", 40000, 0, 500000),
    knob("cold.stumble_s", 8000, 1000, 600000),
    knob("cold.breath_c", 8000, -20000, 40000),
    // (weather, slice 9: the run's weather, weather.rs) the draw's odds of
    // each weather (weights: clear, rain, snow, fog, wind alone), the share
    // of rainy or snowy runs the wind blows with (per mille); the odds of
    // each starting time (weights: dawn, day, dusk, night); the weakest a
    // drawn weather is (per mille: it starts and wanders between this and
    // full); how far its strength wanders a bout (per mille, at most); the
    // place's time a bout moves on (hundredths of an hour)
    knob("weather.clear_pm", 200000, 0, 1000000),
    knob("weather.rain_pm", 250000, 0, 1000000),
    knob("weather.snow_pm", 250000, 0, 1000000),
    knob("weather.fog_pm", 150000, 0, 1000000),
    knob("weather.wind_pm", 150000, 0, 1000000),
    knob("weather.windy_pm", 500000, 0, 1000000),
    knob("weather.dawn_pm", 150000, 0, 1000000),
    knob("weather.day_pm", 400000, 0, 1000000),
    knob("weather.dusk_pm", 200000, 0, 1000000),
    knob("weather.night_pm", 250000, 0, 1000000),
    knob("weather.least_pm", 200000, 0, 1000000),
    knob("weather.wander_pm", 150000, 0, 1000000),
    knob("weather.bout_cm", 100000, 0, 2400000),
    // (weather, slice 7: liquids) the grid's liquids by kind: the film
    // under which blood (and ooze and vomit) does not run and under which
    // it dries away (µm), its push a step (per mille of water's: thicker,
    // slower); oil's film and dry film (µm: it spreads thin); the rain on
    // a stained stack open to the sky (mm a minute at full strength: it
    // thins it and washes it on toward the hollows and grates); the oil a
    // burning stack burns (mm a minute) and the least that burns (µm);
    // the share of the oil a top gains that runs on the grid (per mille);
    // a retch's vomit (ml); (the browser's) how wet blood underfoot makes
    // the ground at its fullest (per mille, toward move.WET_GRIP)
    knob("liquid.blood_film_um", 10000000, 0, 20000000),
    knob("liquid.blood_dry_um", 2000000, 0, 20000000),
    knob("liquid.blood_flow_pm", 500000, 0, 1000000),
    knob("liquid.oil_film_um", 3000000, 0, 20000000),
    knob("liquid.oil_dry_um", 1000000, 0, 20000000),
    knob("liquid.wash_mm_min", 6000, 0, 100000),
    knob("liquid.oil_burn_mm_min", 12000, 0, 600000),
    knob("liquid.oil_least_um", 500000, 0, 20000000),
    knob("liquid.oil_run_pm", 600000, 0, 1000000),
    knob("liquid.vomit_ml", 150000, 0, 2000000),
    knob("liquid.blood_slip_pm", 800000, 0, 1000000),
    knob("water.clear_s", 180000, 1000, 3600000),
    knob("water.dye_drops", 400000, 1000, 100000000),
    // the wind a body afloat spends a second, swimming or treading water,
    // and a head under water (`wind.*`, the browser's Wind: whole-body
    // thousandths a second)
    knob("wind.swim_per_s", 30000, 0, 1000000),
    knob("wind.under_per_s", 70000, 0, 1000000),
    // the weight × time that cracks a block of ice over water a level (kg·s)
    knob("ice.crack_kgs", 150000, 1000, 100000000),
    // (hazards, slice 3: fire, `fire.rs` and the browser's Fire) the share
    // of its heat a block not burning loses a second (per mille); the share
    // of a room's smoke that rises into the room over it a second (per
    // mille); the heat at which ice next to a fire melts; the heat a lit
    // torch or arrow lying gives the blocks it touches, a second
    knob("fire.cool_pm", 100000, 0, 1000000),
    knob("fire.rise_pm", 60000, 0, 1000000),
    knob("fire.melt", 600000, 1000, 100000000),
    knob("fire.item_heat", 200000, 0, 10000000),
    // a weapon's heat taken from the fire; the heat it loses a second; the
    // heat over which it burns flesh; how long a lit torch and a lit arrow
    // burn (ms); how far from a fire a body lights what it holds (mm, to
    // its chest)
    knob("fire.hot", 1000000, 0, 100000000),
    knob("fire.item_cool_s", 40000, 0, 10000000),
    knob("fire.burns_at", 300000, 0, 100000000),
    knob("fire.torch_ms", 600000000, 1000000, 100000000000),
    knob("fire.arrow_ms", 10000000, 1000000, 600000000),
    knob("fire.reach_mm", 1500000, 100000, 5000000),
    // a pot's oil (ml) and how far it spills (mm)
    knob("fire.pot_ml", 1000000, 0, 10000000),
    knob("fire.spill_mm", 800000, 100000, 5000000),
    // the water over a body's feet that puts it out (mm); how long lying
    // puts its flames out (ms); voxels charred a second on a part the
    // flames touch, on a part aflame; cloth voxels burnt away a second on
    // a part aflame
    knob("fire.douse_mm", 600000, 0, 3000000),
    knob("fire.roll_ms", 3000000, 0, 60000000),
    // (bodies, slice 2) rolling counts this many thousandths as much as
    // lying toward `fire.roll_ms` (2000: a 500 ms roll counts a second)
    knob("fire.roll_pm", 2000000, 1000000, 20000000),
    knob("fire.char_per_s", 3000, 0, 1000000),
    knob("fire.burn_per_s", 6000, 0, 1000000),
    knob("fire.cloth_per_s", 20000, 0, 1000000),
    // how fast flames climb from a part aflame to the next with cloth or oil
    // on it (parts a minute)
    knob("fire.spread_per_min", 30000, 0, 6000000),
    // the heat a second mail or plate gains in the flames, and the heat at
    // which it chars the skin under it; how long oil on a body burns (ms);
    // how long a soaked body does not catch (ms)
    knob("fire.metal_per_s", 60000, 0, 10000000),
    knob("fire.metal_burns", 300000, 1000, 100000000),
    knob("fire.oil_ms", 8000000, 0, 600000000),
    knob("fire.soak_ms", 10000000, 0, 600000000),
    // the smoke (per mille) in which a head chokes; voxels a hot weapon or a
    // lit torch chars where it touches; the pain of a voxel charred
    knob("fire.thick_pm", 400000, 0, 1000000),
    knob("fire.touch", 4000, 0, 1000000),
    knob("fire.pain", 3000, 0, 1000000),
    // the wind a head in thick smoke spends a second, and a body aflame
    // (`wind.*`, the browser's Wind)
    knob("wind.smoke_per_s", 25000, 0, 1000000),
    knob("wind.flame_per_s", 60000, 0, 1000000),
    // (hazards, slice 4: mechanisms, `mech.rs` and the browser's Mech) how
    // fast the mill's wheel turns while the race runs (mrad/s), and the
    // water over the race's bed it needs to turn (mm); how fast the lift
    // goes, the windlass winds the portcullis, the sluice's gate moves
    // (mm/s); how fast a door and a lever swing (mrad/s); how far from the
    // chest E reaches a thing (mm)
    knob("mech.wheel_mrad_s", 700000, 0, 20000000),
    knob("mech.wheel_mm", 300000, 0, 3000000),
    knob("mech.lift_mm_s", 500000, 0, 5000000),
    knob("mech.wind_mm_s", 300000, 0, 5000000),
    knob("mech.gate_mm_s", 400000, 0, 5000000),
    knob("mech.door_mrad_s", 2500000, 0, 20000000),
    knob("mech.lever_mrad_s", 5000000, 0, 50000000),
    knob("mech.reach_mm", 1600000, 100000, 5000000),
    // what drives a part (the mill's water; a hand: the windlass, a door,
    // the gate) and what holds one that catches (a body; a weapon jammed in
    // it): a part whose drive is no more than what holds it stalls, for
    // `mech.stall_ms` each time; a stronger one strikes the body (whole
    // units each step: the gears' teeth, a driven part pressing)
    knob("mech.mill_drive", 4000000, 0, 100000000),
    knob("mech.hand_drive", 600000, 0, 100000000),
    knob("mech.body_hold", 1000000, 0, 100000000),
    knob("mech.blade_hold", 2000000, 0, 100000000),
    knob("mech.grind", 2500000, 0, 100000000),
    knob("mech.press", 1500000, 0, 100000000),
    knob("mech.stall_ms", 1000000, 0, 60000000),
    // a hung thing's swing: the time it takes to die away to a third (ms);
    // how much a push (E, or a blow) adds (mrad); the least speed at which
    // it strikes what it swings into (mm/s), and the share of its swing it
    // keeps after (per mille)
    knob("mech.swing_ms", 12000000, 100000, 600000000),
    knob("mech.push_mrad", 250000, 0, 2000000),
    knob("mech.swing_hit_mm_s", 1200000, 0, 20000000),
    knob("mech.swing_keep_pm", 400000, 0, 1000000),
    // how long after a part last moved the page's word that it caught a
    // body is still taken (ms)
    knob("mech.late_ms", 800000, 0, 10000000),
    // (hazards, slice 5: the clone in the living place, the browser's
    // Hazard) on or off; what its way weighs a metre on each danger, over
    // the metre itself (spikes, ice, ice over water, a burning block, thick
    // smoke at its head, deep water it sinks in, deep water it swims, the
    // ground under a hung or raised thing, a moving part's path); a goal
    // dearer a metre than refuse it waits by instead
    knob("clone.hazards", 1000, 0, 1000),
    knob("clone.spikes_cost", 20000, 0, 1000000),
    knob("clone.ice_cost", 3000, 0, 1000000),
    knob("clone.thin_ice_cost", 10000, 0, 1000000),
    knob("clone.fire_cost", 30000, 0, 1000000),
    knob("clone.smoke_cost", 20000, 0, 1000000),
    knob("clone.sink_cost", 40000, 0, 1000000),
    knob("clone.swim_cost", 6000, 0, 1000000),
    knob("clone.under_cost", 4000, 0, 1000000),
    knob("clone.gear_cost", 30000, 0, 1000000),
    knob("clone.refuse_cost", 10000, 0, 1000000),
    // the smoke at its head it leaves (per mille); how far it goes for
    // water when it burns (mm)
    knob("clone.smoke_leave_pm", 200000, 0, 1000000),
    knob("clone.douse_mm", 15000000, 0, 60000000),
    // (weather, slice 8: the clone reads the weather, the browser's
    // WeatherMind) on or off; what its way weighs on poor footing (per
    // mille of the time it loses there: loose snow, standing water) and
    // on footing that holds nothing (m a metre, × what the hold lacks);
    // the hold under which it takes care (per mille: no dash, no lunge,
    // no run) and its walk then (mm/s); the air's share between it and
    // where it thinks you are under which it closes unseen (per mille);
    // how far it sees your prints and blood (mm) and the share of light
    // they need (per mille, as sight.seen_pm: more than a body's); how far
    // it goes to a fire when chilled (mm); the boldness a shiver costs it
    // and fog or a blizzard gives the orc and the undead (a man loses
    // half) (per mille); a torch fetched and lit at night, and how far it
    // goes for one (mm); its throws and arrows led for the wind
    knob("clone.weather", 1000, 0, 1000),
    knob("clone.footing_pm", 1000000, 0, 10000000),
    knob("clone.slip_cost", 2000, 0, 100000),
    knob("clone.care_grip_pm", 500000, 0, 1000000),
    knob("clone.care_walk_mm_s", 1400000, 0, 10000000),
    knob("clone.close_air_pm", 500000, 0, 1000000),
    knob("clone.sign_mm", 12000000, 0, 60000000),
    knob("clone.sign_seen_pm", 150000, 0, 1000000),
    knob("clone.warm_mm", 20000000, 0, 100000000),
    knob("clone.cold_bold_pm", 300000, 0, 1000000),
    knob("clone.fog_bold_pm", 150000, 0, 1000000),
    knob("clone.torch", 1000, 0, 1000),
    knob("clone.torch_mm", 25000000, 0, 100000000),
    knob("clone.wind_lead", 1000, 0, 1000),
    // its chances (a rope cut or a lever pulled over you) on or off; how
    // far out of its way it goes for one (mm of way), and at most one this
    // often (ms)
    knob("clone.chance", 1000, 0, 1000),
    knob("clone.chance_mm", 8000000, 0, 40000000),
    knob("clone.chance_ms", 8000000, 0, 120000000),
    // (solid bodies, slice 5: the minds push, Brink, the browser's only)
    // how much it plays the edges (per mille, 0 off); a fall this deep is a
    // drop (mm; spikes below at any depth), and this deep as deadly as
    // spikes; how far it looks for one, you this near one it plays it, its
    // own back this near one it steps off the line (mm); how long after a
    // shove it presses, or steps away (ms)
    knob("clone.edge_pm", 1000000, 0, 1000000),
    knob("clone.edge_drop_mm", 1500000, 0, 20000000),
    knob("clone.edge_dead_mm", 6000000, 100000, 40000000),
    knob("clone.edge_look_mm", 4000000, 0, 12000000),
    knob("clone.edge_drive_mm", 3000000, 0, 12000000),
    knob("clone.edge_back_mm", 1500000, 0, 12000000),
    knob("clone.edge_press_ms", 1500000, 0, 20000000),
    // (deathmatch, slice 4: more than one foe, Target, the browser's only)
    // how long a mind keeps the foe it chose (ms), how long one that hurt
    // it is preferred (ms), and how many others already fighting a body
    // keep it off that body
    knob("clone.target_hold_ms", 4000000, 0, 60000000),
    knob("clone.target_hurt_ms", 3000000, 0, 60000000),
    knob("clone.target_crowd", 2000, 0, 6000),
    // (instant hits, slice 2: the browser's only) a page's own blow felt at
    // contact: on (1) or as before, at the reply (0); the blood splashed
    // there, a share of a fresh spurt's first burst (pm); how much of the
    // guessed momentum the struck body's flinch takes (pm); how many voxels
    // of flesh, at most, the blade's first layer is (its sound's tear, the
    // splash's size; slice 3's predicted cut)
    knob("hits.at_contact", 1000, 0, 1000),
    knob("hits.splash_pm", 333, 0, 5000),
    knob("hits.flinch_pm", 750, 0, 2000),
    knob("hits.predict_voxels", 24000, 0, 300000),
    // (instant hits, slice 3: the browser's only) the predicted surface cut:
    // on (1) or off (0); of the depth the guessed momentum cuts (voxels),
    // this share is taken (per mille, at least one; none under one voxel);
    // none when a held weapon or shield of the target's comes within
    // this of the blade's path (mm)
    knob("hits.predict", 1000, 0, 1000),
    knob("hits.predict_depth_pm", 500, 0, 1000),
    knob("hits.predict_near_mm", 100, 0, 1000),
    // (bodies, slice 4: the logs and the report) the most harms one body
    // keeps in a life; read by the browser only: how long a log's line
    // shows (s), how many lines each log shows, how near (ms) two lines
    // that say the same thing are to be joined, and how long the
    // after-fight report shows (s)
    knob("harms.max", 400000, 0, 4000000),
    knob("log.fade_s", 8000, 1000, 600000),
    knob("log.lines", 6000, 1000, 20000),
    knob("log.join_ms", 1000000, 0, 10000000),
    knob("report.show_s", 15000, 1000, 600000),
    // (deeper cuts, slice 1: the blow log) whether every committed blow
    // writes its `blow:` line to the server's log: on at 1000, off at 0
    knob("log.blows", 1000, 0, 1000),
    // (deeper cuts, slice 6: a swing fits its range, the page's Bout.fit)
    // on at 1000; where on the weapon passes through the foe (thousandths
    // of it out from its base); how far out (mm) a foe may be past the
    // swing's own reach and still be fitted; how far in (mm) the arc may
    // come; the cone (degrees) a foe must be in; the nearest (mm) two
    // bodies are taken to come
    knob("swing.fit", 1000, 0, 1000),
    knob("swing.fit_at_pm", 500000, 0, 1000000),
    knob("swing.fit_ahead_mm", 300000, 0, 1000000),
    knob("swing.fit_back_mm", 300000, 0, 1000000),
    knob("swing.fit_cone_deg", 45000, 0, 180000),
    knob("swing.fit_near_mm", 500000, 0, 2000000),
    // (deeper cuts, slice 6b) too near for the waist alone, the body steps
    // back: at most step_mm, none under step_min_mm, from step_delay_ms
    // after the swing is let go (client: Bout.fitPlan, main.js stepBackFrame)
    knob("swing.step_mm", 250000, 0, 1000000),
    knob("swing.step_min_mm", 30000, 0, 1000000),
    knob("swing.step_delay_ms", 0, 0, 2000000),
    // (slice 6b) a step only for a body coming in at least this fast
    knob("swing.step_closing_mm_s", 500000, 0, 20000000),
];

/// Every knob: the stored value, else the default.
pub fn effective(db: &Db<Arena>) -> fold3::Result<Vec<(String, i64)>> {
    db.read(effective_in)
}

/// The same, read from a snapshot you already hold.
pub fn effective_in(r: &ArenaRead<'_>) -> fold3::Result<Vec<(String, i64)>> {
    Ok(snapshot_in(r)?.into_iter().map(|(k, v)| (k.to_owned(), v)).collect())
}

// Scan the sparse override table once and borrow static names in declaration
// order. Body figures and obsolete overrides share this table. Fold3's
// tx.read() sees the committed state at the start of a write transaction.
pub(crate) fn snapshot_in(r: &ArenaRead<'_>) -> fold3::Result<Vec<(&'static str, i64)>> {
    let mut values: Vec<_> = KNOBS.iter().map(|k| (k.key, k.default)).collect();
    for row in r.tuning.iter() {
        let (key, value) = row?;
        if let Some(&index) = BY_KEY.get(&key) {
            values[index].1 = value;
        }
    }
    Ok(values)
}

// Only the definition index and the owned keys Fold3 expects are shared.
// Overrides always come from the current snapshot.
static BY_KEY: std::sync::LazyLock<std::collections::HashMap<String, usize>> =
    std::sync::LazyLock::new(|| KNOBS.iter().enumerate().map(|(i, k)| (k.key.to_owned(), i)).collect());

/// Whether a change in the shared tuning table can affect `effective_in`.
pub(crate) fn is_knob(key: &str) -> bool {
    BY_KEY.contains_key(key)
}

/// Look up a value in declaration order, as returned by `snapshot_in`.
pub(crate) fn snapshot_value(values: &[(&str, i64)], key: &str) -> i64 {
    let entry = values[BY_KEY[key]];
    debug_assert_eq!(entry.0, key);
    entry.1
}

/// One knob's value as `r` holds it: the stored value, else the default.
/// Panics for a key that is not in `KNOBS` (a programming error).
pub fn value_in(r: &ArenaRead<'_>, key: &str) -> fold3::Result<i64> {
    let (name, &index) = BY_KEY.get_key_value(key).unwrap_or_else(|| panic!("{key} is not in tuning::KNOBS"));
    Ok(r.tuning.get(name)?.unwrap_or(KNOBS[index].default))
}

/// Store an override. Errs for an unknown key or a value outside the knob's bounds.
pub fn set(db: &Db<Arena>, key: &str, value: i64) -> Result<(), String> {
    let knob = KNOBS
        .iter()
        .find(|k| k.key == key)
        .ok_or_else(|| format!("unknown tuning key {key:?}"))?;
    if !(knob.min..=knob.max).contains(&value) {
        return Err(format!(
            "{key} must be within {}..={}, got {value}",
            knob.min, knob.max
        ));
    }
    db.write(|tx| tx.tuning.upsert(key.to_string(), value))
        .map_err(|e| e.to_string())
}

/// Drop every override. (A body's figures kept in the same table,
/// `crate::build`, are not overrides and stay.)
pub fn reset(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        let kept: Vec<(String, i64)> = tx
            .read()
            .tuning
            .iter()
            .filter(|row| row.as_ref().map_or(true, |(k, _)| crate::build::is_figure_key(k)))
            .collect::<fold3::Result<_>>()?;
        tx.tuning.clear()?;
        for (k, v) in kept {
            tx.tuning.upsert(k, v)?;
        }
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::memory;

    fn gravity(db: &fold3::schema::Db<crate::schema::Arena>) -> i64 {
        effective(db)
            .unwrap()
            .into_iter()
            .find(|(k, _)| k == "move.sv_gravity")
            .unwrap()
            .1
    }

    #[test]
    fn overhead_camera_knobs_are_seeded() {
        let want = [
            ("cam.over_pitch_deg", 50000, 20000, 85000),
            ("cam.over_fov_deg", 30000, 10000, 90000),
            ("cam.over_dist", 22000, 5000, 80000),
            ("cam.over_follow", 8000, 500, 30000),
            ("cam.over_lean", 1000, 0, 4000),
            ("cam.over_turn", 540000, 90000, 2000000),
            ("cam.over_pick_px", 12000, 2000, 40000),
            ("cam.over_waist", 500, 300, 1000),
            ("sight.shut_1_ms", 3000, 500, 30000),
            ("sight.shut_2_ms", 5500, 500, 30000),
            ("sight.shut_3_ms", 8000, 500, 30000),
            ("sight.clear_ms", 1000, 0, 5000),
            ("sight.murk_keep", 120, 0, 600),
            ("sight.blend_deg", 6000, 0, 30000),
            ("sight.ring_speed", 12000, 1000, 60000),
            ("sight.outline_ms", 1000, 100, 5000),
            ("sight.outline", 700, 0, 1000),
        ];
        for (key, default, min, max) in want {
            let k = KNOBS
                .iter()
                .find(|k| k.key == key)
                .unwrap_or_else(|| panic!("{key}"));
            assert_eq!((k.default, k.min, k.max), (default, min, max), "{key}");
        }
        assert_eq!(KNOBS.len(), 679); // (the keep: clone.vantage) (the tower: fall.terminal_mm_s) (beasts, slice 3: bite.force_pm) (the tower: fall.lethal_mm, fall.burst_mm) (organs and the downed: down.struck_pm) (faster networking: dm.bots) (shellshock: armour.ceramic_g, armour.aramid_g, armour.shatter_mm) (deeper cuts, slice 4: build.blow_exp_pm) (faster networking: dm.interp_min_ms) (deeper cuts, slice 3: armour.soft_*: 2) (deeper cuts, slice 2: strike.bone_drag_pm) (deeper cuts, slice 6b: swing.step*: 4) (deeper cuts, slice 6: swing.fit*: 6) (deeper cuts, slice 1: log.blows) (instant hits, slice 3: hits.predict, hits.predict_depth_pm, hits.predict_near_mm) (instant hits, slice 2: hits.at_contact, hits.splash_pm, hits.flinch_pm, hits.predict_voxels) (rules as data, slice 6: dm.heat_half_s, dm.heat_death, dm.heat_fight) (rules as data, slice 3: dm.lag_ms, dm.band_ms, dm.blow_slack_mm) (rules as data, slice 2: fall.air_mm, fall.push_ms, fall.check) (deathmatch, slice 6: rag.freeze_ms) (deathmatch, slice 4: clone.target_*: 3) (solid bodies, slice 5: clone.edge_*: 7) (solid bodies, slice 4: balance.*: 9) (solid bodies, slice 3: meet.*: 4) (solid bodies, slice 2: push.*: 4) (solid bodies, slice 1: body.radius_mm, body.ease_mm_s) (deathmatch, slice 5: dm.*: 5) (deathmatch, slice 3: dm.*: 5) (spikes that kill: spikes.units) (fix 9: rain.pool_l) (fix 8: wall.*: 3) (weather, slice 9: weather.*: 13) (weather, slice 8: clone.weather, footing_pm, slip_cost, care_grip_pm, care_walk_mm_s, close_air_pm, sign_mm, sign_seen_pm, warm_mm, cold_bold_pm, fog_bold_pm, torch, torch_mm, wind_lead: 14) (weather, slice 7: move.OIL_GRIP, liquid.*: 12) (weather, slice 6: cold.*: 34) (weather, slice 5: fog.*: 6) (weather, slice 4: gale.*: 6) (weather, slice 3: move.SNOW_GRIP, snow.*: 11) (weather, slice 2: move.WET_GRIP, water.seep_mm_min, rain.*: 9) (weather, slice 1b: water.dry_um, water.still_um) (weather, slice 1: water.flow_pm, water.keep_pm, water.film_um, water.soak_grass_mm_min, water.soak_earth_mm_min, water.pour_l) (weather and light, slice L4: sight.seen_pm, sight.dazzle_pm, sight.moon_pm) (the flail, slice 4: flail.link_mm, flail.wrap_cost_pm, flail.wrap_load_pm; slice 3: flail.slack_mm; slice 2: flail.spin_mm, flail.spin_push, flail.pull; inventory, slice 4: gear.burden_pm; armour finished: armour.refill_ms, armour.knock_pm, armour.knock_units; weapon damage: wear.snap, wear.snap_fill_mm, wear.bone_pm, wear.honed_pm, wear.hone_ms, wear.mend_ms, wear.anvil_reach_mm; firearms, slice 1: shot.tissue_drag_pm, shot.cavity_j, shot.neck_mm, gun.plate_pm, gun.reload_ms; realistic: 3; slice 2: 7)
    }

    #[test]
    fn guard_and_crouch_knobs_are_seeded() {
        let want = [
            // thousandths of a ms (ruling R1): 120 ms
            ("guard.raise_ms", 120000, 0, 2000000),
            // stage 3D-2: thousandths of momentum a gram of the guard's
            // weight brings
            ("guard.weight_pm", 930, 0, 10000),
            ("guard.glance_pm", 650, 0, 1000),
            ("guard.hold_pm", 1200, 100, 20000),
            // thousandths of momentum a second: 100 a second
            ("guard.drain_per_s", 100000, 0, 10000000),
            // 1050 ms
            ("guard.open_ms", 1050000, 0, 5000000),
            // mm, as clash.give_mm
            ("guard.push_mm", 275, 0, 1000),
            // stage 3D-3: the weight in grams at or under which a guard
            // rises in guard.raise_ms (heavier, longer in proportion; 0
            // turns it off), and, read by the browser only, the weight a
            // raised guard slows the walk past
            ("guard.raise_g", 2900, 0, 50000),
            ("guard.walk_g", 4500, 0, 50000),
            // stage 3D-3: an edge a yielding face stopped is held 499 ms
            // at most (ruling S12); a point through it keeps
            // half of what it lost
            ("shield.bite_ms", 499999, 0, 2000000),
            ("shield.pierce_pm", 500, 0, 1000),
            ("crouch.drop_mm", 300, 0, 600),
            // as clone.walk_mm_s: 800 mm/s
            ("crouch.speed_mm_s", 800000, 0, 8000000),
            // 150 ms
            ("crouch.ms", 150000, 0, 2000000),
        ];
        for (key, default, min, max) in want {
            let k = KNOBS
                .iter()
                .find(|k| k.key == key)
                .unwrap_or_else(|| panic!("{key}"));
            assert_eq!((k.default, k.min, k.max), (default, min, max), "{key}");
        }
    }

    #[test]
    fn parry_knobs_are_seeded() {
        let want = [
            // thousandths of a ms (ruling R1): 240 ms (Task 4's
            // calibration; 150 at the start)
            ("parry.window_ms", 240000, 0, 1000000),
            // 300 ms
            ("parry.rest_ms", 300000, 0, 5000000),
            // 1.365 ms per whole unit of guard weight
            ("parry.open_pm", 1343, 0, 10000),
            ("parry.open_two_hands_pm", 700, 100, 2000),
            // 900 ms and 1900 ms
            ("parry.open_min_ms", 900000, 0, 5000000),
            ("parry.open_max_ms", 1900000, 0, 5000000),
            // half as much again; never less than as struck
            ("parry.force_pm", 1500, 1000, 5000),
            // mm, as guard.push_mm
            ("parry.back_mm", 700, 0, 3000),
            // read by the browser only: 400 ms
            ("parry.back_ms", 400000, 0, 2000000),
        ];
        for (key, default, min, max) in want {
            let k = KNOBS
                .iter()
                .find(|k| k.key == key)
                .unwrap_or_else(|| panic!("{key}"));
            assert_eq!((k.default, k.min, k.max), (default, min, max), "{key}");
        }
    }

    #[test]
    fn wind_and_dash_knobs_are_seeded() {
        let want = [
            // wind spent per dash, light, heavy, full charge, jump (plain
            // units against a whole body's 1000)
            ("wind.dash", 180, 0, 2000),
            ("wind.light", 70, 0, 2000),
            ("wind.heavy", 140, 0, 2000),
            ("wind.charge", 100, 0, 2000),
            ("wind.jump", 60, 0, 2000),
            // thousandths a second (as guard.drain_per_s): 40 and 35 a second
            ("wind.hold_per_s", 40000, 0, 2000000),
            ("wind.run_per_s", 35000, 0, 2000000),
            // per 1000 whole units of momentum the guard took
            ("wind.block", 320, 0, 2000),
            // 160 a second
            ("wind.regen_per_s", 160000, 0, 2000000),
            ("wind.guard_regen_pm", 400, 0, 1000),
            // thousandths of a ms (ruling R1): 1400 ms
            ("wind.rest_ms", 1400000, 0, 10000000),
            ("wind.fresh_pm", 500, 0, 1000),
            // 1000 ms
            ("wind.gasp_ms", 1000000, 0, 10000000),
            ("wind.dash_floor_pm", 500, 0, 1000),
            ("wind.force_floor_pm", 600, 0, 1000),
            ("wind.windup_pm", 1400, 1000, 3000),
            ("wind.guard_floor_pm", 600, 0, 1000),
            ("wind.raise_pm", 1400, 1000, 3000),
            ("wind.jump_floor_pm", 600, 0, 1000),
            ("wind.lung_gain", 25, 0, 200),
            ("wind.lungs_floor_pm", 150, 0, 1000),
            // (fix-ups, call 5) per broken rib, and the floor
            ("wind.rib_pm", 80, 0, 1000),
            ("wind.ribs_floor_pm", 400, 0, 1000),
            ("wind.clone_rest", 250, 0, 1000),
            ("wind.clone_ready", 700, 0, 1000),
            // a switch, as clone.evade: 0 off, 1000 on
            ("wind.show", 0, 0, 1000),
            // mm, as crouch.drop_mm
            ("dash.drop_mm", 350, 0, 600),
        ];
        assert_eq!(want.len(), 27);
        for (key, default, min, max) in want {
            let k = KNOBS
                .iter()
                .find(|k| k.key == key)
                .unwrap_or_else(|| panic!("{key}"));
            assert_eq!((k.default, k.min, k.max), (default, min, max), "{key}");
        }
    }

    /// Stage 3C: the dash is a short, low step with no cooldown.
    #[test]
    fn the_dash_is_a_short_step_with_no_cooldown() {
        let want = [
            // 12.5 m/s
            ("move.BOOST_SPEED", 12500),
            // thousandths of a ms: 200 ms
            ("move.BOOST_MS", 200000),
            // 6 m/s
            ("move.BOOST_EXIT", 6000),
            ("move.BOOST_COOLDOWN", 0),
        ];
        for (key, default) in want {
            let k = KNOBS
                .iter()
                .find(|k| k.key == key)
                .unwrap_or_else(|| panic!("{key}"));
            assert_eq!(k.default, default, "{key}");
            assert!((k.min..=k.max).contains(&k.default), "{key}");
        }
    }

    #[test]
    fn clash_knobs_are_seeded() {
        let want = [
            // stage 3D-2: thousandths of momentum a gram of a carried
            // weapon brings (it was 150 per mille of its light's force)
            ("clash.carried_pm", 11, 0, 1000),
            ("clash.two_hands_pm", 1300, 1000, 3000),
            ("clash.tip_pm", 500, 0, 1000),
            // calibrated against the owner's examples (stage 3B-1 Task 5)
            ("clash.even_pm", 250, 0, 1000),
            // stage 3D-2 (call 4): grams of arm behind a blow in line, per
            // arm driving it; how much of an attack's force over its
            // weapon's light counts in a cut (Stop 1, ruling M1); the most
            // speed either weapon is credited with, thousandths of mm/s as
            // sever.max_speed_mm_s (40 m/s)
            ("clash.arm_g", 6000, 0, 20000),
            ("clash.drive_pm", 1000, 0, 1000),
            ("clash.max_speed_mm_s", 40000000, 0, 100000000),
            // thousandths of a ms, as strike.hit_pause_ms (ruling R1): 250 ms
            ("clash.give_ms", 250000, 0, 2000000),
            // mm, as cam.down_forward: the browser reads 0.3 m
            ("clash.give_mm", 300, 0, 1000),
        ];
        for (key, default, min, max) in want {
            let k = KNOBS
                .iter()
                .find(|k| k.key == key)
                .unwrap_or_else(|| panic!("{key}"));
            assert_eq!((k.default, k.min, k.max), (default, min, max), "{key}");
        }
    }

    #[test]
    fn clone_fight_knobs_are_seeded() {
        let want = [
            ("clone.walk_mm_s", 2800000, 8000000),
            ("clone.light", 600, 1000),
            ("clone.heavy", 250, 1000),
            ("clone.charged", 150, 1000),
            ("clone.pause_min_ms", 600000, 10000000),
            ("clone.pause_max_ms", 1200000, 10000000),
        ];
        for (key, default, max) in want {
            let k = KNOBS
                .iter()
                .find(|k| k.key == key)
                .unwrap_or_else(|| panic!("{key}"));
            assert_eq!((k.default, k.min, k.max), (default, 0, max), "{key}");
        }
    }

    /// Stage 3E-1: the clever clone's mind, skill and boldness dials.
    #[test]
    fn clever_clone_knobs_are_seeded() {
        for (key, default, min, max) in [("clone.mind", 1000, 0, 1000), ("clone.skill", 5000, 0, 10000), ("clone.bold_pm", 400, 0, 1000)] {
            let k = KNOBS.iter().find(|k| k.key == key).unwrap_or_else(|| panic!("{key}"));
            assert_eq!((k.default, k.min, k.max), (default, min, max), "{key}");
        }
    }

    /// Stage 3E, the clever clone's second slice: how strongly being hurt
    /// makes it careful.
    #[test]
    fn clone_fear_knob_is_seeded() {
        let k = KNOBS.iter().find(|k| k.key == "clone.fear_pm").unwrap();
        assert_eq!((k.default, k.min, k.max), (600, 0, 1000));
    }

    /// Stage 3E, the clever clone's third slice: how far past the player's
    /// danger distance a helpless clone runs.
    #[test]
    fn clone_flee_knob_is_seeded() {
        let k = KNOBS.iter().find(|k| k.key == "clone.flee_mm").unwrap();
        assert_eq!((k.default, k.min, k.max), (1000, 0, 5000));
    }

    /// Stage 3E, the clever clone's fourth slice: its senses.
    #[test]
    fn clone_senses_knobs_are_seeded() {
        for (key, default, min, max) in [
            ("clone.senses", 1000, 0, 1000),
            ("clone.show", 0, 0, 1000),
            ("clone.react_pm", 1000, 0, 5000),
            ("clone.eye_out_deg", 100000, 0, 180000),
            ("clone.eye_in_deg", 60000, 0, 180000),
            ("clone.memory_ms", 3000000, 0, 30000000),
            ("clone.hear_pm", 1000, 0, 5000),
            ("clone.blade", 1000, 0, 1000),
            ("clone.read_pm", 1000, 0, 5000),
            ("clone.guard", 1000, 0, 1000),
            ("clone.parry_pm", 1000, 0, 5000),
            ("clone.pace", 1000, 0, 1000),
            ("clone.run_mm_s", 6000000, 0, 8000000),
            ("clone.gear", 1000, 0, 1000),
            ("clone.regear_ms", 20000, 0, 120000),
            ("gear.pick_margin_pm", 200, 0, 1000),
            ("gear.follow_ms", 400, 0, 3000),
            ("clone.armour", 1000, 0, 1000),
            ("clone.unfit_pm", 200, 0, 1000),
            ("clone.stand", 1000, 0, 1000),
            // (the bow, slice 4)
            ("clone.archer", 1000, 0, 1000),
            ("clone.aim_mrad", 25000, 0, 500000),
            ("clone.bow_near_mm", 5000000, 0, 24000000),
            ("clone.bow_far_mm", 12000000, 0, 24000000),
            ("clone.weave_mm", 1500000, 0, 6000000),
            // (throwing, slice 2)
            ("clone.throw", 1000, 0, 1000),
            ("clone.throw_near_mm", 4000000, 0, 24000000),
            ("clone.throw_far_mm", 10000000, 0, 24000000),
            ("clone.throw_wait_ms", 1500000, 0, 20000000),
        ] {
            let k = KNOBS.iter().find(|k| k.key == key).unwrap_or_else(|| panic!("{key}"));
            assert_eq!((k.default, k.min, k.max), (default, min, max), "{key}");
        }
    }

    /// Stage 3D-4: a stow or a draw takes 500 ms (stored in thousandths
    /// of a ms), read where it is used.
    #[test]
    fn the_stow_move_knob_is_seeded() {
        let k = KNOBS.iter().find(|k| k.key == "stow.move_ms").unwrap();
        assert_eq!((k.default, k.min, k.max), (500000, 0, 2000000));
        let db = memory();
        assert_eq!(db.read(|r| value_in(r, "stow.move_ms")).unwrap(), 500000);
        set(&db, "stow.move_ms", 250000).unwrap();
        assert_eq!(db.read(|r| value_in(r, "stow.move_ms")).unwrap(), 250000);
    }

    /// Stage 3E: the dead clone lies 3 s before a new one may come.
    #[test]
    fn the_spawn_delay_knob_is_seeded() {
        let k = KNOBS.iter().find(|k| k.key == "spawn.delay_ms").unwrap();
        assert_eq!((k.default, k.min, k.max), (3000000, 0, 600000000));
        let db = memory();
        assert_eq!(db.read(|r| value_in(r, "spawn.delay_ms")).unwrap(), 3000000);
    }

    #[test]
    fn effective_uses_defaults_when_empty() {
        let db = memory();
        assert_eq!(effective(&db).unwrap().len(), 679); // (the keep: clone.vantage) (Shellshock: ceramic_g, aramid_g, shatter_mm)
        assert_eq!(gravity(&db), 27500);
    }

    #[test]
    fn sparse_snapshot_matches_point_reads_in_read_and_write_transactions() {
        fn check(r: &ArenaRead<'_>) -> fold3::Result<()> {
            let values = snapshot_in(r)?;
            let mut expected = Vec::new();
            for k in KNOBS {
                let key = k.key.to_owned();
                let value = r.tuning.get(&key)?.unwrap_or(k.default);
                assert_eq!(value_in(r, &key)?, value);
                assert_eq!(snapshot_value(&values, &key), value);
                expected.push((key, value));
            }
            assert_eq!(effective_in(r)?, expected);
            Ok(())
        }

        let db = memory();
        set(&db, "strike.cut_cost", 250).unwrap();
        let before = db.snapshot();
        db.write(|tx| {
            check(&tx.read())?;
            tx.tuning.upsert("body.1.look".into(), 7)?;
            tx.tuning.upsert("removed.key".into(), 99)?;
            tx.tuning.upsert("strike.cut_cost".into(), 1000)?;
            tx.tuning.upsert("shot.brain".into(), 0)?;
            // The write handle sees staged changes. Its read snapshot does not.
            assert_eq!(tx.tuning.get(&"strike.cut_cost".to_string())?, Some(1000));
            assert_eq!(snapshot_value(&snapshot_in(&tx.read())?, "strike.cut_cost"), 250);
            check(&tx.read())?;
            tx.tuning.remove(&"strike.cut_cost".to_string())?;
            check(&tx.read())
        }).unwrap();
        check(&db.at(&before)).unwrap();
        db.read(check).unwrap();
        db.write(|tx| {
            tx.tuning.clear()?;
            check(&tx.read())
        }).unwrap();
    }

    /// A point always needs a real thrust to pierce, and piercing always
    /// costs something.
    #[test]
    fn piercing_knobs_have_floors() {
        let db = memory();
        assert!(set(&db, "strike.thrust_cos", 499).is_err());
        assert!(set(&db, "strike.pierce_cost", 49).is_err());
        set(&db, "strike.thrust_cos", 500).unwrap();
        set(&db, "strike.pierce_cost", 50).unwrap();
    }

    #[test]
    fn strike_knobs_have_defaults() {
        let db = memory();
        let all = effective(&db).unwrap();
        assert_eq!(all.len(), 679);
        let get = |k: &str| all.iter().find(|(n, _)| n == k).unwrap().1;
        assert_eq!(get("strike.cut_cost"), 60);
        assert_eq!(get("strike.speed_gain"), 10000);
        assert_eq!(get("strike.bind"), 45); // (deeper cuts: lowered from 200)
        assert_eq!(get("strike.hit_pause_ms"), 60000);
        assert_eq!(get("strike.charge_ms"), 900_000);
        assert_eq!(get("strike.charge_gain"), 1500);
        assert_eq!(get("strike.charge_quicken"), 250);
        assert_eq!(get("strike.thrust_cos"), 820);
        assert_eq!(get("strike.pierce_cost"), 500);
        assert_eq!(get("blunt.split"), 30000);
        assert_eq!(get("blunt.burst"), 2750);
        assert_eq!(get("blunt.skin_cost"), 300);
        assert_eq!(get("blunt.bruise_1"), 80000);
        assert_eq!(get("blunt.bruise_2"), 560000);
        assert_eq!(get("blunt.bruise_3"), 600000);
        assert_eq!(get("break.partly"), 500);
        assert_eq!(get("sever.max_pieces"), 4000000);
        assert_eq!(get("sever.fling"), 5000);
        assert_eq!(get("sever.push_mm_s"), 600000);
        assert_eq!(get("sever.max_speed_mm_s"), 9000000);
        assert_eq!(get("blood.max_wounds"), 16000);
        assert_eq!(get("blood.rate"), 3000);
        assert_eq!(get("blood.fade_ms"), 14000000);
        assert_eq!(get("blood.piece_dry_ms"), 4000000);
        assert_eq!(get("blood.drip"), 5000);
        assert_eq!(get("blood.max_drops"), 3000000);
        assert_eq!(get("blood.min_rate"), 10000);
        assert_eq!(get("blood.max_cells"), 120000000);
        assert_eq!(get("clone.evade"), 1000);
        assert_eq!(get("clone.evade_range_mm"), 1800000);
    }

    #[test]
    fn the_cell_limit_tops_out_at_120000_cells() {
        let db = memory();
        assert!(set(&db, "blood.max_cells", 120_000_000).is_ok());
        assert!(set(&db, "blood.max_cells", 120_000_001).is_err());
    }

    /// Stage 3D-2: the thrust factor and the guard's estimated weight are
    /// gone, as knobs and as keys `set` takes.
    #[test]
    fn the_thrust_factor_and_the_guard_estimate_are_gone() {
        for key in ["clash.thrust_pm", "guard.momentum_pm", "guard.length_pm"] {
            assert!(KNOBS.iter().all(|k| k.key != key), "{key}");
            assert!(set(&memory(), key, 1000).is_err(), "{key}");
        }
    }

    /// A store written before stage 3D-2 may still hold overrides of the
    /// three removed knobs: it loads, they are ignored, and every knob
    /// (the four new ones too) reads as stored or as its default.
    #[test]
    fn a_store_with_the_removed_knobs_still_loads() {
        let db = memory();
        db.write(|tx| {
            tx.tuning.upsert("clash.thrust_pm".to_string(), 3500)?;
            tx.tuning.upsert("guard.momentum_pm".to_string(), 1150)?;
            tx.tuning.upsert("guard.length_pm".to_string(), 550)?;
            tx.tuning.upsert("clash.even_pm".to_string(), 300)
        })
        .unwrap();
        let all = effective(&db).unwrap();
        assert_eq!(all.len(), 679);
        assert!(all.iter().all(|(k, _)| !k.contains("thrust_pm")));
        let get = |k: &str| all.iter().find(|(n, _)| n == k).unwrap().1;
        assert_eq!(get("clash.even_pm"), 300);
        assert_eq!(get("clash.carried_pm"), 11);
        assert_eq!(get("clash.arm_g"), 6000);
        assert_eq!(get("clash.drive_pm"), 1000);
        assert_eq!(get("clash.max_speed_mm_s"), 40_000_000);
        assert_eq!(get("guard.weight_pm"), 930);
        db.read(|r| {
            crate::clash::Knobs::read(r).unwrap();
            crate::guard::Knobs::read(r).unwrap();
        });
    }

    #[test]
    fn stored_value_wins() {
        let db = memory();
        set(&db, "move.sv_gravity", 20000).unwrap();
        assert_eq!(gravity(&db), 20000);
    }

    #[test]
    fn set_rejects_unknown_key() {
        let db = memory();
        assert!(set(&db, "move.nope", 1).is_err());
        db.read(|r| assert_eq!(r.tuning.len().unwrap(), 0));
    }

    #[test]
    fn set_rejects_out_of_bounds() {
        let db = memory();
        assert!(set(&db, "move.sv_gravity", -5).is_err());
        assert!(set(&db, "move.sv_gravity", 100001).is_err());
        assert_eq!(gravity(&db), 27500);
    }

    #[test]
    fn reset_restores_defaults() {
        let db = memory();
        set(&db, "move.sv_gravity", 20000).unwrap();
        reset(&db).unwrap();
        assert_eq!(gravity(&db), 27500);
    }
}
