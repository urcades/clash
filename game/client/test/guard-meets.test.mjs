// The guard in the clone's blow's way (stage 3B-2, Task 5b): with the
// player standing in a guard and the clone at its mind's stand-off throwing
// its sword (tools/guard-scene.mjs), what the blade path meets first at
// every frame phase: the guarding weapon, or flesh.
import test from "node:test";
import assert from "node:assert/strict";
import { GUARDS, table, summary, weaponFirst, standOff } from "../tools/guard-scene.mjs";

// The sword in either hand (the left hand's guard has its own keys:
// GUARDS.blade.left), the clone at its stand-off, and nearer (0.12 m,
// 0.06 m) and further (0.12 m): a clone that has just stepped in or not yet
// closed.
for (const [which, name] of [["middle", "the_middle_guard_meets_the_clones_sword_before_flesh"], ["high", "the_high_guard_meets_a_blow_at_the_head_before_flesh"], ["low", "the_low_guard_meets_a_blow_at_the_legs_before_flesh"]]) {
  test(name, () => {
    const d = standOff();
    for (const g of ["sword", "sword (left hand)"]) for (const dist of [d - 0.12, d - 0.06, d, d + 0.12]) {
      const t = table(GUARDS[g], which, { dist });
      console.log(`# ${g} ${which} guard, the clone ${dist.toFixed(3)} m off: ${summary(t)}`);
      assert.ok(weaponFirst(t), `${g}: the ${which} guard ${dist.toFixed(3)} m off: ${summary(t)}`);
    }
  });
}

// The other styles at the stand-off, printed, and asserted where they hold.
// Not asserted: the two-handed spear's high guard (the left hand holds
// the shaft no higher: see GUARDS), the gloves (the forearm behind the
// glove is met by a blow from the side) and the dagger (it covers almost
// nothing).
const ASSERTED = {
  mace: ["middle", "high", "low"], "mace (left hand)": ["middle", "high", "low"], "sword (two hands)": ["middle", "high", "low"], "mace (two hands)": ["middle", "high", "low"],
  spear: ["middle", "low"], "spear (one hand)": ["middle", "high", "low"],
};
test("every_styles_guard_against_the_clones_sword", () => {
  const out = [], failed = [];
  for (const name of Object.keys(GUARDS)) {
    if (name === "sword" || name === "sword (left hand)") continue; // (the named tests)
    for (const which of ["middle", "high", "low"]) {
      const t = table(GUARDS[name], which);
      out.push(`# ${name} ${which}: ${summary(t)}`);
      if ((ASSERTED[name] || []).includes(which) && !weaponFirst(t)) failed.push(`${name} ${which}`);
    }
  }
  console.log(out.join("\n"));
  assert.deepEqual(failed, [], `guards that let flesh be met first: ${failed.join(", ")}`);
});

test("the_other_slashes_are_printed", () => {
  // (the mind's clone swings only the plain standing variant: the slash;
  // the sweep and the backhand, which a moving player makes, for the record)
  for (const variant of ["sweep", "backhand"]) console.log(`# sword middle guard against the ${variant}: ${summary(table(GUARDS.sword, "middle", { variant }))}`);
});
