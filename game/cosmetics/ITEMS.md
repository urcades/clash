# Outfits as items (round 8, experimental)

Every outfit in the viewer is now a set of separate items. Each item has its
own voxels, a layer and a material for every voxel. Nothing here is wired
into the game; `items.json` is a catalogue the game could import later.

## items.json

- `materials`: each material's density (kg/m³), `mg` (what one worn voxel
  weighs, in milligrams), `sheet_mm` and whether the game already has it.
- `items[]`: `name`, `outfit`, `layer`, `material` (the main one),
  `materials` (voxel counts), `covers` (the game's armour pieces it sits
  over, from `armour::piece_of`), `mass_g`, `voxel_count`, `voxels`.
- Each voxel is `[part, x, y, z, material, rrggbb, flush]`. The cell is in the
  part's own frame, as `armour::Cell` is (world = `armour::origins()[part]` +
  cell). `flush` 1 means it lies in place of a skin cell, as the game's cloth
  and mail suits do. 0 means it sits outside the body, as plate does.
- Items an outfit borrows from the game's own suits are listed as
  `{game: true, suit, piece}` and have no voxels of their own.

Layers, from the skin out: `skin` (flush, like the game's cloth), `under`
(worn under armour), `armour`, `over` (belts, mantles, sashes). An item keeps
its whole shape even where a later one covers it, so a chiton is still a
whole chiton under a cuirass.

## Mass

A worn voxel is a sheet over a 20 mm face, not a solid 20 mm cube. The game
already weighs its own armour this way (tuning `armour.plate_g` 4600 mg,
`armour.mail_g` 5000, `armour.cloth_g` 1250), so these use the same numbers
for steel, iron, mail and cloth. The other materials are density × 400 mm² ×
a sheet thickness.

| material | game? | density | sheet | mg per voxel |
|---|---|---|---|---|
| steel, iron | yes | 7850, 7700 | 1.5 mm | 4600 (the game's plate) |
| mail | yes | 7800 | | 5000 (the game's) |
| cloth | yes | 300 | | 1250 (the game's) |
| leather | yes | 900 | 3 mm | 1080 |
| padding | yes | 250 | 15 mm | 1500 |
| bronze | new | 8800 | 1.5 mm | 5280 |
| scale (lamellar) | new | 4200 (plates + lacing) | 3 mm | 5040 |
| fur | new | 350 | 15 mm | 2100 |
| straw | new | 120 | 5 mm | 240 |
| aramid (soft armour) | new | 1440 | 8 mm | 4610 |
| polymer (plastic) | new | 1200 | 3 mm | 1440 |
| ceramic (hard plate) | new | 2600 | 6 mm | 6240 |
| glass (visors) | new | 2500 | 5 mm | 5000 |

The resulting outfits are in a believable range: the legionary is about 13 kg
(cuirass 9.6), the hoplite 15.5 (cuirass 8.1, greaves 3.5), the cataphract's
scale coat 14.6, a robe 6 to 7, and the powered suits 30 to 68 kg.

The new materials would each need a full `ITEM_MATERIALS` row (shear, impact,
absorb, keen, shatter, point, spread) before the game could use them. Their
rough feel: bronze is a softer, heavier steel; scale is between mail and plate;
fur and straw are cloth that hardly stops anything; aramid catches points and
spreads blunt blows; ceramic is very hard but shatters (`shatter_pm` high);
polymer and glass are light and brittle.

## Known rough spots

- Robes and gowns are filled solid where they fall clear of the body, so
  long ones weigh a little more than a real garment would.
- A tunic under a cuirass is only drawn where it shows (sleeves and skirt).

## Regenerate

Open `index.html`. The "Items" list turns items on and off; "View: material"
colours each voxel by material. `window.Cos.items(look, true)` returns the
catalogue for one look.

## Round 9: tactical variants, more power suits, kit

- Tactical: `tactical` (woodland), `tactical-desert` (digital camo, chest
  rig, boonie, shemagh), `tactical-urban` (grey blocks, black carrier,
  balaclava, helmet with night-vision tubes), `tactical-jungle` (tiger
  stripe, rolled sleeves, web belt and suspenders, bandana),
  `tactical-arctic` (snow camo, white carrier, goggles down).
- Power suits: `powered-recon` (matte black, slit visor, aerial),
  `powered-medic` (white, red crosses, twin lenses), `powered-engineer`
  (yellow, hazard stripes, faceplate, tool pack), `powered-vanguard` (red and
  gold, T visor, one great pauldron, a fin), `powered-salvage` (plates from
  different suits, rust).
- `kit`: none, light (magazines, sidearm, bandage) or full (also a
  tourniquet, radio, knife, grenades, canteen, light). Each kit thing is
  stuck onto the outside of whatever is worn, so it sits on a vest, a rig or
  a suit's plates. Kit carries its own real mass (`grams` on the item: a
  pistol 950 g, six loaded magazines 2.9 kg) rather than its voxels' sheet
  weight. On a suit the bandage becomes sealant foam and the mags clamp to
  the thigh.

## Round 10: insurgents vs response team

Original two-sided close-quarters looks in the spirit of team tactical
shooters (no franchise faction copied, no lettering):
- Insurgents: `insurgent-jacket` (leather jacket, jeans, sneakers, ski mask,
  chest rig), `insurgent-hoodie` (hood up, cargo trousers, face bandana),
  `insurgent-track` (tracksuit with stripes, beanie, bandana, rig),
  `insurgent-fatigue` (camo jacket over jeans, olive balaclava, tan rig).
- Response team: `response-swat` (navy, carrier, helmet with visor down),
  `response-gasmask` (black, gas mask with filter, headset), `response-ranger`
  (ranger green, tan carrier, goggles up, headset), `response-cap` (navy,
  cap, sunglasses, headset). Carriers carry a blank pale ID panel front and
  back, and shoulder patches in a team colour.

## Rounds 11 and 12: plain armours, bronze and brass

New outfits: `jerkin`, `cuir-bouilli`, `lamellar`, `brigandine`, `hauberk`,
`byrnie`, `blackened-plate`, `munition-plate`, `russeted-plate` (round 11);
`bronze-plate`, `russet-brass`, `black-brass`, `bronze-scale`,
`brass-brigandine`, `bronze-lamellar`, `bronze-cuirass` (round 12). All are
male-form entries in items.json (the outfit code works on both forms).

Most of them wear the game's own cloth or mail suit underneath (padding,
mail sleeves). Those pieces are listed as `{game: true, suit, piece}`.
Six outfits refinish the game's plate instead of adding cells (the
outfit's `res.tint[suit](rgb, x, y, z)`): blackened-plate, munition-plate,
russeted-plate, bronze-plate, russet-brass and black-brass.
Their game pieces carry `finish` (the outfit) and `recolour`: the game's own
cells, `[part, x, y, z, rrggbb]` in armour::Cell's part frame, in the new
colour. As items they are the game's plate pieces in a new finish. In
material terms: blackened, munition and russeted stay steel; bronze-plate is
bronze; russet-brass and black-brass are steel with brass (bronze) rims.

Bronze is aged, with a little verdigris (hash-placed, heavier in dark
creases). Helpers in cosmetics.js: `lameOf`, `scaleOf`, `bronzeFinish`,
`aged`, `refinish`, `spangen` (the conical riveted helmet with nasal),
`ironCap` (with a brim for a kettle hat), `armingCap`.

## Round 13: visor rig

`visor-rig` (after a reference illustration of Ed's, an original design):
items `suit` (polymer shell, black grip stripes round the right thigh,
wrist bands), `gloves`, `thigh and knee plates` (ceramic), `boots`,
`helmet` (an egg-shaped polymer shell, open at the mouth, a wraparound
visor of glass graded dark to amber to yellow with a pale streak, a brow
over it, pods at the ears with lamps; 2.4 kg), `modular rig` (slate aramid
vest, chest pouches with red tabs, a buckle ladder, big waist pouches;
9 kg), `belt`, `air tank` (steel, 6.5 kg) and `hose` (yellow, 0.4 kg).

Revised after Ed's notes: the helmet is now a full-face motorcycle-style
shell (long and boxy, running back past the skull, its jaw cut back at an
angle) with a cap-like peak jutting out over a big dark visor streaked amber
(the lower face showing through at the bottom), mesh panels on the crown's
sides, a dial and two buttons on each cheek and a lip at the back.

Second revision: the visor is all orange like snow goggles (gold at the brow,
deep orange below, toward rose at the sides as a polarized lens, two pale
reflection streaks), and a chin guard now closes the face below the visor,
covering the mouth and jaw and meeting the shell at a dark seam.

Third revision: the visor is goggles, not a panel. The face opening runs from
the brow past the mouth; an orange lens covers the eyes and cheekbones one
cell off the face, its lower edge cut up round the bridge of the nose, and
wraps back into the shell at the sides. The nose, mouth and the front of the
chin are bare. The chin guard wraps the jaw and the bottom of the face and
meets the shell at the cheeks.

Fourth revision: the goggles are a curved band (a cylinder round the head's
vertical axis, radius 5.1 to 6.4, rows 34 to 38, z >= -1) wrapping from
temple to temple round the front of the helmet, cut up round the nose, with
a dark frame above and below; the cheek buttons moved down below it.
